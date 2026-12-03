use crate::models::JavaInstallation;
use reqwest::Client;
use std::collections::HashSet;
use std::io::Cursor;
use std::path::{Path, PathBuf};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Scans common Windows directories, PATH, JAVA_HOME, and launcher runtime for Java installations.
pub fn discover_java_installations(data_dir: &Path) -> Vec<JavaInstallation> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(java_home) = std::env::var("JAVA_HOME") {
        candidates.push(PathBuf::from(java_home).join("bin").join("java.exe"));
    }

    let search_roots = [
        PathBuf::from(r"C:\Program Files\Java"),
        PathBuf::from(r"C:\Program Files\Eclipse Adoptium"),
        PathBuf::from(r"C:\Program Files\AdoptOpenJDK"),
        PathBuf::from(r"C:\Program Files\Microsoft"),
        PathBuf::from(r"C:\Program Files\Zulu"),
        PathBuf::from(r"C:\Program Files\BellSoft"),
        PathBuf::from(r"C:\Program Files\Amazon Corretto"),
        PathBuf::from(r"C:\Program Files (x86)\Java"),
        data_dir.join("runtime").join("java"),
    ];

    for root in &search_roots {
        if let Ok(entries) = std::fs::read_dir(root) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    let bin_java = path.join("bin").join("java.exe");
                    if bin_java.exists() {
                        candidates.push(bin_java);
                    }
                    // Also check one level deeper (e.g., runtime/java/temurin-21/jdk-21.../bin/java.exe)
                    if let Ok(sub_entries) = std::fs::read_dir(&path) {
                        for sub in sub_entries.flatten() {
                            let sub_java = sub.path().join("bin").join("java.exe");
                            if sub_java.exists() {
                                candidates.push(sub_java);
                            }
                        }
                    }
                }
            }
        }
    }

    if let Ok(path_env) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_env) {
            let exe = dir.join("java.exe");
            if exe.exists() {
                candidates.push(exe);
            }
        }
    }

    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for exe in candidates {
        let canonical = std::fs::canonicalize(&exe).unwrap_or(exe);
        let key = canonical.to_string_lossy().to_lowercase();
        if seen.contains(&key) || !canonical.exists() {
            continue;
        }
        seen.insert(key);
        if let Some(info) = inspect_java(&canonical) {
            found.push(info);
        }
    }

    found.sort_by(|a, b| b.major_version.cmp(&a.major_version));
    found
}

pub fn inspect_java(java_exe: &Path) -> Option<JavaInstallation> {
    // Try fast reading of `<java_root>/release` file first
    if let Some(java_root) = java_exe.parent().and_then(|p| p.parent()) {
        let release_file = java_root.join("release");
        if let Ok(content) = std::fs::read_to_string(&release_file) {
            let mut version_str = None;
            let mut vendor_str = None;
            for line in content.lines() {
                if let Some(v) = line.strip_prefix("JAVA_VERSION=") {
                    version_str = Some(v.trim_matches('"').trim().to_string());
                } else if let Some(v) = line.strip_prefix("IMPLEMENTOR=") {
                    vendor_str = Some(v.trim_matches('"').trim().to_string());
                }
            }
            if let Some(ver) = version_str {
                if let Some(major) = parse_java_major(&ver) {
                    return Some(JavaInstallation {
                        path: java_exe.to_path_buf(),
                        major_version: major,
                        full_version: ver,
                        vendor: vendor_str.unwrap_or_else(|| "Java".to_string()),
                    });
                }
            }
        }
    }

    // Fallback: invoke `java -version` without flashing console window
    let mut cmd = std::process::Command::new(java_exe);
    cmd.arg("-version");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd.output().ok()?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    for line in combined.lines() {
        if let Some(start) = line.find('"') {
            if let Some(end) = line[start + 1..].find('"') {
                let ver = &line[start + 1..start + 1 + end];
                if let Some(major) = parse_java_major(ver) {
                    return Some(JavaInstallation {
                        path: java_exe.to_path_buf(),
                        major_version: major,
                        full_version: ver.to_string(),
                        vendor: "Java".to_string(),
                    });
                }
            }
        }
    }
    None
}

pub fn parse_java_major(version: &str) -> Option<u32> {
    let cleaned = version.trim();
    if let Some(rest) = cleaned.strip_prefix("1.") {
        rest.split(|c: char| !c.is_ascii_digit())
            .next()
            .and_then(|s| s.parse::<u32>().ok())
    } else {
        cleaned
            .split(|c: char| !c.is_ascii_digit())
            .next()
            .and_then(|s| s.parse::<u32>().ok())
    }
}

/// Picks the most compatible Java installation for a requested Minecraft Java major version.
pub fn select_best_java(
    installs: &[JavaInstallation],
    required_major: u32,
) -> Option<JavaInstallation> {
    if installs.is_empty() {
        return None;
    }
    // 1. Exact match preferred
    if let Some(exact) = installs.iter().find(|j| j.major_version == required_major) {
        return Some(exact.clone());
    }
    // 2. For Java 8, older MC (<1.17) sometimes breaks on Java 17+, prefer lowest >= required (e.g., 8 -> 11 -> 17 -> 21)
    let mut candidates: Vec<&JavaInstallation> = installs
        .iter()
        .filter(|j| j.major_version >= required_major)
        .collect();
    candidates.sort_by_key(|j| j.major_version);
    candidates.first().map(|&j| j.clone())
}

/// Downloads and extracts an Eclipse Adoptium Temurin JRE for Windows x64 into `<data_dir>/runtime/java/temurin-<major>`.
pub async fn download_adoptium_jre(
    client: &Client,
    data_dir: &Path,
    major_version: u32,
) -> Result<JavaInstallation, String> {
    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{major_version}/ga/windows/x64/jre/hotspot/normal/eclipse"
    );
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Ошибка запроса Adoptium JRE {major_version}: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Adoptium вернул HTTP {} для Java {major_version}",
            resp.status()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Ошибка скачивания JRE {major_version}: {e}"))?;

    let target_dir = data_dir
        .join("runtime")
        .join("java")
        .join(format!("temurin-{major_version}"));
    if target_dir.exists() {
        let _ = std::fs::remove_dir_all(&target_dir);
    }
    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Не удалось создать папку Java: {e}"))?;

    let target_clone = target_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let reader = Cursor::new(bytes);
        let mut archive =
            zip::ZipArchive::new(reader).map_err(|e| format!("Некорректный ZIP JRE: {e}"))?;
        for i in 0..archive.len() {
            let mut file = archive
                .by_index(i)
                .map_err(|e| format!("Ошибка чтения архива JRE: {e}"))?;
            let Some(rel_path) = file.enclosed_name().map(|p| p.to_path_buf()) else {
                continue;
            };
            let out_path = target_clone.join(rel_path);
            if file.is_dir() {
                std::fs::create_dir_all(&out_path)
                    .map_err(|e| format!("Ошибка создания папки JRE: {e}"))?;
            } else {
                if let Some(parent) = out_path.parent() {
                    std::fs::create_dir_all(parent)
                        .map_err(|e| format!("Ошибка создания папки JRE: {e}"))?;
                }
                let mut outfile = std::fs::File::create(&out_path)
                    .map_err(|e| format!("Ошибка создания файла JRE: {e}"))?;
                std::io::copy(&mut file, &mut outfile)
                    .map_err(|e| format!("Ошибка распаковки JRE: {e}"))?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Ошибка потока распаковки JRE: {e}"))??;

    // Locate java.exe inside extracted directory
    let installs = discover_java_installations(data_dir);
    installs
        .into_iter()
        .find(|j| j.path.starts_with(&target_dir))
        .ok_or_else(|| "Java скачана, но java.exe не найден в архиве.".to_string())
}
