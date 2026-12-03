fn main() {
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let out_icon = out_dir.join("icon.ico");
    std::fs::copy("icons/icon.ico", &out_icon).expect("copy icons/icon.ico to OUT_DIR");
    let win = tauri_build::WindowsAttributes::new().window_icon_path(&out_icon);
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(win))
        .expect("failed to run tauri_build");
}
