<div align="center">

<img src="ui/src/assets/skyline-icon.png" alt="Skyline Launcher Logo" width="128" />

# ⚡ SKYLINE LAUNCHER

**Нативный игровой лаунчер для Minecraft с двойным движком (Java Edition + Rust Horizon), встроенным P2P-кооперативом без Radmin/Hamachi, облачными аккаунтами Supabase и кислотно-лаймовым интерфейсом.**

[![Release v0.4.0](https://img.shields.io/badge/Release-v0.4.0-A3FF12?style=for-the-badge&labelColor=121824)](https://github.com/skyl1neeee/skyline-launcher/releases/latest)
![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-A3FF12?style=for-the-badge&logo=windows&logoColor=0A0E16&labelColor=121824)
![Core](https://img.shields.io/badge/Core-Rust%20%2B%20Tauri%20v2-A3FF12?style=for-the-badge&logo=rust&logoColor=0A0E16&labelColor=121824)
![Frontend](https://img.shields.io/badge/UI-React%20%2B%20TypeScript-38BDF8?style=for-the-badge&logo=react&logoColor=0A0E16&labelColor=121824)
![Cloud](https://img.shields.io/badge/Cloud-Supabase%20Auth%20%2B%20DB-3ECF8E?style=for-the-badge&logo=supabase&logoColor=0A0E16&labelColor=121824)
![P2P](https://img.shields.io/badge/Co--op-Iroh%20P2P%20%2B%20UPnP-A3FF12?style=for-the-badge&labelColor=121824)

</div>

---

## 📸 Интерфейс и установщик

<table>
<tr>
<td align="center" width="50%">
  <img src="docs/preview-home.png" alt="Главный экран Skyline Launcher" />
  <br />
  <sub><b>Главная:</b> выбор сборок Java / Rust Horizon, профиль и быстрый запуск</sub>
</td>
<td align="center" width="50%">
  <img src="docs/preview-accounts.png" alt="Вкладка Аккаунты и Skyline Cloud" />
  <br />
  <sub><b>Аккаунты:</b> регистрация и вход через Supabase БД, своя аватарка, Оффлайн и Ely.by</sub>
</td>
</tr>
<tr>
<td align="center" width="50%">
  <img src="docs/preview-friends.png" alt="Друзья и P2P-кооператив Skyline Launcher" />
  <br />
  <sub><b>Друзья и P2P:</b> заявки в друзья через Supabase БД и комнаты без Radmin/Hamachi</sub>
</td>
<td align="center" width="50%">
  <img src="docs/preview-installer.png" alt="Установщик Skyline Launcher Setup" width="440" />
  <br />
  <sub><b>Нативный установщик для Windows:</b> сжатый пакет (~16.3 МБ) с ярлыками и деинсталляцией</sub>
</td>
</tr>
</table>

---

## ✨ Ключевые возможности

<table>
<tr>
<td width="50%" valign="top">

### 🚀 Двойной движок: Java & Rust Horizon
* **Minecraft: Java Edition** — полная поддержка **Vanilla, Fabric, Quilt, NeoForge, Forge** и любых версий с автоматической загрузкой библиотек, ассетов и **Adoptium JRE** в один клик.
* **Horizon (Rust-клиент)** — нативная сборка на движке Horizon (Stable / Beta / Alpha), загрузка релизов и встроенный конфигуратор **HUD & Tweaks** (`Fullbright`, `Zoom`, `FPS`, `Keystrokes`, `Minimap`, `AutoReconnect`) + поддержка **Wasm / Lua / `.hmod`** модов.

</td>
<td width="50%" valign="top">

### 🌐 Друзья через БД и игра без Radmin и Hamachi
* **Заявки в друзья по базе данных Supabase** — поиск игроков с проверкой существования ника в БД (`launcher_profiles`), отправка, принятие и отклонение заявок.
* **Встроенный P2P-туннель (`iroh` QUIC NAT-traversal + `igd-next` UPnP)** прямо во вкладке **«Друзья»**.
* Хост выбирает порт локального сервера (`Открыть для сети`) и получает короткий **код комнаты** или прямой адрес при пробросе UPnP.
* Гости подключаются по коду комнаты — лаунчер поднимает локальный прокси и умеет сразу запускать игру с автовходом в мир (`QuickPlay` / `--server`).

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ☁️ Skyline Cloud, Ely.by и свои аватарки
* **Skyline Cloud (Supabase)** — регистрация и вход по логину/e-mail и паролю, хранение профиля и синхронизация пользовательской **аватарки (`.png`, `.jpg`, `.webp`)** через удалённую БД и Supabase Storage.
* **Ely.by + `authlib-injector`** — полная поддержка скинов, плащей и 2FA.
* **Оффлайн-аккаунты** — генерация никнейма и локальная аватарка без подключения к сети.

</td>
<td width="50%" valign="top">

### 📦 Сборки, моды Modrinth и кастомизация
* **Импорт и экспорт сборок** — экспорт профилей в `.zip` (при желании вместе с мирами `saves/`), а также импорт `.mrpack` (Modrinth), CurseForge и `.zip` с авторазрешением зависимостей.
* **Каталог Modrinth** — поиск модов, ресурспаков, шейдеров, проверка обновлений и мгновенная установка.
* **Acid Lime & Obsidian UI** — настройка акцентного цвета, размытия стекла, собственного фона, магнитных кнопок и курсора; всё работает внутри нативного **WebView2-окна** (никаких вкладок внешнего браузера!).

</td>
</tr>
</table>

---

## ⬇️ Установка (Windows 10 / 11 x64)

1. Перейдите в раздел **[Releases (v0.4.0)](https://github.com/skyl1neeee/skyline-launcher/releases/latest)** этого репозитория.
2. Скачайте **`SkylineLauncher-Setup-0.4.0.exe`**.
3. Запустите установщик, выберите папку (по умолчанию `%LOCALAPPDATA%\Programs\Skyline Launcher`) и отметьте создание ярлыков на Рабочем столе и в меню «Пуск».
4. Удалить программу в любой момент можно штатно через **Параметры Windows → Установленные приложения** («Skyline Launcher»).

> [!TIP]
> **Требования:** Windows 10/11 (x64) с системным компонентом Microsoft Edge WebView2 Runtime (предустановлен в Windows 11 и большинстве систем Windows 10). Java-среда при необходимости скачивается самим лаунчером автоматически.

---

## 🏗️ Архитектура проекта

```text
mc-launcher/
├── src/                  # Rust + Tauri v2 backend
│   ├── main.rs           # Tauri IPC команды, события запуска и управление состоянием
│   ├── models.rs         # Конфигурация сборок, аккаунтов, друзей и тем
│   ├── auth.rs           # Оффлайн UUID + Ely.by Yggdrasil / 2FA авторизация
│   ├── cloud_auth.rs     # Интеграция с Supabase (регистрация, вход, загрузка аватарок)
│   ├── minecraft.rs      # Манифесты Mojang/Fabric/Quilt/NeoForge/Forge и запуск JVM
│   ├── horizon.rs        # Управление Rust Horizon клиентом, .hmod / Wasm / Lua
│   ├── coop.rs           # P2P кооператив поверх iroh (QUIC NAT traversal) и UPnP
│   ├── mods.rs           # Modrinth API, установка/обновление/импорт модов
│   ├── modpacks.rs       # Экспорт .zip и импорт .mrpack / CurseForge / Skyline сборок
│   └── java.rs           # Поиск системной Java и скачивание Adoptium JRE
├── ui/                   # Frontend (React 19 + TypeScript + Framer Motion + Lucide)
│   └── src/
│       ├── pages/        # Главная, Сборки, Моды, Друзья, Аккаунты, Кастомизация, Консоль, Настройки
│       └── components/   # Sidebar, TitleBar, PixelAvatar, MagneticButton, BackdropCanvas
├── installer/            # Нативный Win32 GUI установщик (SkylineLauncher-Setup.exe)
├── supabase/             # SQL-схема (RLS + Storage bucket) и Edge Function launcher-auth
└── icons/                # Иконка приложения icon.ico / icon.png
```

---

## 🛠️ Сборка из исходников (Windows GNU Toolchain)

### Требования
* **Rust** (`x86_64-pc-windows-gnu` + MinGW-w64 / `windres`)
* **Node.js 20+** и `npm`
* **Python 3** (для упаковки архива установщика)

### 1. Сборка фронтенда и лаунчера
```powershell
# Настройка каталога сборки вне облачных папок (например OneDrive)
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\mc-launcher-target"

# Сборка веб-интерфейса
npm --prefix ui install
npm --prefix ui run build

# Сборка релизного бинарника
.\build.bat
```

### 2. Сборка установщика `.exe`
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\installer\build_installer.ps1
# Готовый установщик появится в .\dist\SkylineLauncher-Setup-0.4.0.exe
```

### 3. Юнит-тесты
```powershell
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\mc-launcher-target"
cargo test
```

---

<div align="center">
  <sub>Skyline Launcher v0.4.0 • Rust + Tauri v2 + React + Supabase + Iroh P2P</sub>
</div>
