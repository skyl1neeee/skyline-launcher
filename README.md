<div align="center">

# ✦ SKYLINE LAUNCHER

**Нативный лаунчер нового поколения для Minecraft (Java Edition + Rust Horizon 26.3) в спокойном матовом стиле Antigravity с единым профилем Supabase, мульти-привязкой аккаунтов, живыми статусами друзей и низкопинговым кооперативом.**

[![Release v0.5.1](https://img.shields.io/badge/Release-v0.5.1-7C9CFF?style=for-the-badge&labelColor=141821)](https://github.com/skyl1neeee/skyline-launcher/releases)
![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-7C9CFF?style=for-the-badge&logo=windows&logoColor=0B0D12&labelColor=141821)
![Core](https://img.shields.io/badge/Core-Rust%20%2B%20Tauri%20v2-5B7CFA?style=for-the-badge&logo=rust&logoColor=FFFFFF&labelColor=141821)
![Frontend](https://img.shields.io/badge/UI-React%2019%20%2B%20TypeScript-38BDF8?style=for-the-badge&logo=react&logoColor=0B0D12&labelColor=141821)
![Cloud](https://img.shields.io/badge/Cloud-Supabase%20Realtime-3ECF8E?style=for-the-badge&logo=supabase&logoColor=0B0D12&labelColor=141821)
![P2P](https://img.shields.io/badge/Multiplayer-Direct%20TCP%20%2B%20UPnP%20%2B%20Iroh-7C9CFF?style=for-the-badge&labelColor=141821)

</div>

---

## 📸 Интерфейс v0.5.1 (Antigravity UI)

<table>
<tr>
<td align="center" width="50%">
  <img src="docs/preview-home.png" alt="Главный экран Skyline Launcher v0.5.1" />
  <br />
  <sub><b>Главная:</b> спокойный тёмный интерфейс с волнами, строкой состояния запуска и быстрым стартом</sub>
</td>
<td align="center" width="50%">
  <img src="docs/preview-mods.png" alt="Каталог модов Horizon Rust 26.3 и Modrinth" />
  <br />
  <sub><b>Каталог модов:</b> 300+ модов, шейдеров и WASM-модулей Horizon Rust + Modrinth для Java</sub>
</td>
</tr>
<tr>
<td align="center" width="50%">
  <img src="docs/preview-skins.png" alt="Менеджер и онлайн-база скинов" />
  <br />
  <sub><b>Скины:</b> отдельная онлайн-база, загрузка .png и универсальный переключатель Classic / Slim</sub>
</td>
<td align="center" width="50%">
  <img src="docs/preview-friends.png" alt="Социальная вкладка Друзья с Supabase Realtime" />
  <br />
  <sub><b>Друзья (Realtime):</b> поиск по тегу в БД, заявки и мгновенное подключение к хосту друга в 1 клик</sub>
</td>
</tr>
<tr>
<td align="center" width="50%">
  <img src="docs/preview-play-together.png" alt="Вкладка Играть вместе — сервер и прямое подключение" />
  <br />
  <sub><b>Играть вместе:</b> запуск собственного сервера Java/Horizon с уведомлением друзей и вход по IP / коду</sub>
</td>
<td align="center" width="50%">
  <img src="docs/preview-accounts.png" alt="Мульти-привязка аккаунтов к единому профилю" />
  <br />
  <sub><b>Аккаунты:</b> единый профиль БД, мульти-привязка Ely.by / Skyline Cloud / Microsoft / Оффлайн</sub>
</td>
</tr>
</table>

---

## ✨ Ключевые возможности v0.5.1

<table>
<tr>
<td width="50%" valign="top">

### 🚀 Двойной движок: Java Edition & Horizon Rust 26.3
* **Minecraft: Java Edition** — полная поддержка **Vanilla, Fabric, Quilt, NeoForge, Forge**, автозагрузка **Adoptium JRE**, единый менеджер модов, шейдеров и ресурс-паков Modrinth + строка состояния запуска с фазами и таймером.
* **Horizon (Rust-клиент 26.3)** — полноценный каталог из **300+ модов, шейдеров, ресурс-паков и датапаков** (`dl.playhorizon.dev`), автосинхронизация WASM-модулей (`Zoom`, `FPS Overlay`, `Keystrokes`) и конфигуратор **HUD & Tweaks**.
* **Стабильный запуск и кастомная заставка Skyline** — собственное окно загрузки **SKYLINE LAUNCHER** (`skyline-branding.zip` + `darkMojangStudiosBackground`) во всех версиях Java и Horizon, исправлено зависание/вылет `-805306369` при старте мира и двойная пересборка Vulkan.

</td>
<td width="50%" valign="top">

### 🔐 Единый профиль, мульти-привязка и OAuth
* **Мульти-привязка (`linked_accounts`)** — привязывайте несколько способов входа (**Skyline Cloud**, **Ely.by**, **Microsoft / Mojang**, **Оффлайн**) к одному профилю в базе данных Supabase.
* **Быстрый старт через сторонний вход** — при первом входе через Ely.by или Microsoft не нужно придумывать пароль: открывается модальное окно выбора только уникального **никнейма-тега** для друзей и мультиплеера.
* **Плавная 3D-карусель входа** — плавная смена карточек провайдеров с динамической адаптацией оттенков под выбранный акцент темы лаунчера.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🌐 Друзья (Supabase Realtime) и «Играть вместе»
* **Строго социальная вкладка «Друзья»** — только поиск по тегу в БД, входящие/исходящие заявки и список друзей с живым статусом (**«В сети»**, **«Хостит игру»**) на базе WebSocket-подписки **Supabase Realtime**.
* **Мгновенные push-уведомления** — при запуске сервера у всех друзей в сети появляется баннер с кнопкой **«Быстро подключиться»**.
* **Защищённая вкладка «Играть вместе»** — полностью скрыта до авторизации в БД; объединяет запуск выделенного сервера (Java / Horizon), прямой вход по IP/ссылке и низкопинговый кооператив (**Direct TCP / UPnP + Iroh QUIC P2P**).

</td>
<td width="50%" valign="top">

### 🎨 Скины, Antigravity UI и волны
* **Отдельная вкладка «Скины»** — онлайн-каталог с поиском, подтягиванием с **Ely.by**, загрузкой своих `.png` и универсальным переключателем модели **Classic (4px) / Slim (3px)** для Java и Horizon Rust.
* **Спокойный стиль Antigravity** — тёмная матовая палитра (`#0B0D12` / `#141821` / `#7C9CFF`), гармоничные оттенки элементов, настраиваемое стекло и свой фон.
* **Атмосферные эффекты** — включаемый/отключаемый **снег** в лаунчере и интерактивные многослойные **волны на фоне**, реагирующие на курсор мыши.

</td>
</tr>
</table>

---

## ⬇️ Установка (Windows 10 / 11 x64)

1. Перейдите в раздел **[Releases](https://github.com/skyl1neeee/skyline-launcher/releases)** этого репозитория.
2. Скачайте **`SkylineLauncher-Setup-0.5.1.exe`**.
3. Запустите установщик, выберите папку (по умолчанию `%LOCALAPPDATA%\Programs\Skyline Launcher`) и при желании отметьте создание ярлыков на Рабочем столе и в меню «Пуск».
4. Удалить лаунчер в любой момент можно штатно через **Параметры Windows → Установленные приложения** («Skyline Launcher»).

> [!TIP]
> **Требования:** Windows 10/11 (x64) с системным компонентом Microsoft Edge WebView2 Runtime (предустановлен в Windows 11 и большинстве сборок Windows 10). Java-среда (Adoptium JRE) скачивается самим лаунчером автоматически при первом запуске нужной версии.

---

## 🏗️ Архитектура проекта

```text
mc-launcher/
├── src/                      # Rust + Tauri v2 backend
│   ├── main.rs               # Tauri IPC команды, события запуска и управление состоянием
│   ├── models.rs             # Конфигурация сборок, аккаунтов, друзей и тем
│   ├── config.rs             # Загрузка/сохранение JSON-конфига и миграция тем
│   ├── auth.rs               # Оффлайн UUID, Ely.by Yggdrasil + 2FA, Microsoft Device Code
│   ├── cloud_auth.rs         # Единый профиль Supabase, linked_accounts, друзья и лобби
│   ├── skins.rs              # Онлайн-база скинов, загрузка .png и Classic/Slim для Java + Horizon
│   ├── splash.rs             # Кастомное окно загрузки Skyline Launcher (skyline-branding.zip)
│   ├── minecraft.rs          # Манифесты Mojang/Fabric/Quilt/NeoForge/Forge и запуск JVM
│   ├── horizon.rs            # Rust Horizon 26.3, каталог dl.playhorizon.dev, WASM и Win32 watchdog
│   ├── server.rs             # Встроенный запуск локального сервера Java / Horizon для кооператива
│   ├── coop.rs               # P2P кооператив поверх iroh (QUIC NAT traversal), TCP и UPnP
│   ├── mods.rs               # Modrinth API, установка/обновление/управление модами и паками
│   ├── modpacks.rs           # Экспорт .zip и импорт .mrpack / CurseForge / Skyline сборок
│   └── java.rs               # Поиск системной Java и скачивание Adoptium JRE
├── ui/                       # Frontend (React 19 + TypeScript + Framer Motion + Supabase Realtime)
│   └── src/
│       ├── hooks/            # useCloudRealtime (WebSocket-статусы лобби и push-уведомления)
│       ├── pages/            # Home, Profiles, Mods, Skins, PlayTogether, Friends, Accounts, Customize, Logs, Settings
│       └── components/       # LaunchStatusBar, AtmosphericEffects (волны/снег), SwipeCardDeck, HorizonModsView
├── installer/                # Нативный Win32 GUI установщик (SkylineLauncher-Setup-0.5.1.exe)
├── supabase/                 # SQL-миграции (RLS, Realtime publication) и Edge Functions
└── icons/                    # Иконка приложения icon.ico / icon.png
```

---

## 🛠️ Сборка из исходников (Windows GNU Toolchain)

### Требования
* **Rust** (`x86_64-pc-windows-gnu` + MinGW-w64 / `windres`)
* **Node.js 20+** и `npm`
* **Python 3** (для упаковки payload-архива установщика)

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
# Готовый установщик появится в .\dist\SkylineLauncher-Setup-0.5.1.exe
```

### 3. Юнит-тесты
```powershell
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\mc-launcher-target"
cargo test --quiet
```

---

<div align="center">
  <sub>Skyline Launcher v0.5.1 • Rust + Tauri v2 + React + Supabase Realtime + Direct TCP / UPnP / Iroh P2P</sub>
</div>
