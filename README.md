# Мастерская сборки

Клиентский плагин `local.trainer` для Vrata. Гость устанавливает на оправку сначала подшипник, затем вал. Каждый участник собирает свой узел и может начать заново.

Основа: [пример SDK](https://github.com/vrata-labs/platform/tree/f2a5d841b770ad4a4e1bdca4c3a51f68919ea086/packages/room-plugin-sdk/examples/local-trainer). Лицензия кода: [Apache-2.0](LICENSE).

Из примера Дмитрия Серкова перенесены `client.js` в `src/` и `manifest.json` в корень. [Версия и контрольные суммы исходников](docs/context/inputs.md).

## Локальная сборка

Нужны Node.js 22.18 или новее в ветке 22, npm и заполненный кэш npm. Укажите в `VRATA_SDK_TGZ` путь к архиву SDK 0.4.0 из [реестра Vrata](https://app.vrataspace.ru/assets/plugin-sdk/releases.json). Первая команда проверяет SHA-256 до установки.

```sh
npm run sdk
npm ci --offline
npm run check
```

Для тестов QuickJS укажите в `VRATA_PLATFORM` корень [собранной платформы](docs/context/inputs.md) с зависимостями runtime-web. Для сборки без тестов выполните `npm run build`. Результат: `dist/plugin.vrata-plugin.json`.
