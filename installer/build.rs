use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=../icons/icon.ico");
    println!("cargo:rerun-if-changed=../dist/payload.zip");

    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR");
    let out_path = std::path::Path::new(&out_dir);
    let rc_path = out_path.join("installer.rc");
    let res_path = out_path.join("installer_res.o");
    let copied_ico = out_path.join("app.ico");
    std::fs::copy("../icons/icon.ico", &copied_ico).expect("copy icon.ico to OUT_DIR");

    let rc_content =
        "1 ICON \"app.ico\"\n\
         1 VERSIONINFO\n\
         FILEVERSION 0,5,4,0\n\
         PRODUCTVERSION 0,5,4,0\n\
         BEGIN\n\
           BLOCK \"StringFileInfo\"\n\
           BEGIN\n\
             BLOCK \"040904B0\"\n\
             BEGIN\n\
               VALUE \"ProductName\", \"Skyline Launcher Setup\"\n\
               VALUE \"FileDescription\", \"Skyline Launcher Setup\"\n\
               VALUE \"FileVersion\", \"0.5.4\"\n\
               VALUE \"ProductVersion\", \"0.5.4\"\n\
             END\n\
           END\n\
           BLOCK \"VarFileInfo\"\n\
           BEGIN\n\
             VALUE \"Translation\", 0x409, 1200\n\
           END\n\
         END\n";
    std::fs::write(&rc_path, rc_content).expect("write installer.rc");

    let status = Command::new("windres")
        .current_dir(out_path)
        .arg("installer.rc")
        .arg("-O")
        .arg("coff")
        .arg("-o")
        .arg(&res_path)
        .status()
        .expect("windres failed");
    assert!(status.success(), "windres exited with error");
    println!("cargo:rustc-link-arg={}", res_path.display());
}
