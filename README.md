# DeviceHub

Универсальный центр управления и мониторинга заряда беспроводной периферии для Windows в стиле Apple iOS Liquid Glass.

## Возможности

- **Умный старт и авто-поиск устройств** — при первом запуске сканирует подключённые USB / 2.4 ГГц / Bluetooth девайсы, определяет бренд (`Logitech`, `Razer`, `SteelSeries`, `HyperX`, `MCHOSE`, `Attack Shark`, `AJAZZ`, `Wooting`, `Lamzu`, `Keychron`, `AULA` и др.) и **автоматически подбирает фото** модели с вырезанным фоном (плюс можно загрузить своё фото).
- **Живой заряд батареи** — встроенные драйверы для **MCHOSE V9 Pro**, **Attack Shark X3**, **AJAZZ AK820 MAX**, любых беспроводных устройств **Logitech HID++ 2.0** и **Bluetooth-устройств Windows**, системный трей и уведомления о низком заряде.
- **Наушники и студийный микрофон** — громкость, баланс Л/П, баланс Игра/Чат, микшер приложений, 10-полосный эквалайзер с предпрослушиванием, тест 7.1, голосовой мониторинг (слышать себя) и обработка микрофона в реальном времени.
- **Мышь** — скорость указателя, выключение акселерации, шаг скролла, Sniper Shift (DPI Clutch), калькулятор eDPI и тест частоты опроса / дабл-клика.
- **Клавиатура** — Snap Tap / SOCD (`Last Input`, `Neutral`, `First Input`), 3D-тестер WASD, Игровой режим (блокировка Win / Caps / Alt+Tab / Alt+F4), KeyControl (`Caps -> F13`, `RAlt -> Mute Mic`), частота повтора и NKRO-тест.

## Установка (для пользователей)

Скачайте готовый установщик **`DeviceHub-Setup-1.0.0.exe`** со страницы [Releases](https://github.com/abdullah66999/DeviceHub/releases) и запустите — Python и Node.js устанавливать не нужно.

## Разработка и сборка из исходников

```bash
npm install
pip install -r backend/requirements.txt pyinstaller

# Запуск в режиме разработки
npm run dev

# Сборка фронтенда и Windows-установщика
npm run build:backend
npm run dist:win
```
