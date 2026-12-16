# YouGile Timetracking Bot

[![Typescript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)](https://www.typescriptlang.org/) [![Docker Hub](https://img.shields.io/badge/Docker-0db7ed?logo=docker&logoColor=white)](https://hub.docker.com/r/m4l3vich/yougile-timetracking-bot) [![JavaScript Style Guide](https://img.shields.io/badge/code_style-standard-brightgreen.svg)](https://standardjs.com) [![Docker Image Size](https://img.shields.io/docker/image-size/m4l3vich/yougile-timetracking-bot)](https://hub.docker.com/r/m4l3vich/yougile-timetracking-bot) [![Powered by puregram](https://img.shields.io/badge/puregram-24A1DE?logo=telegram&logoColor=white)](https://puregram.cool)

[English](README-EN.md)

Бот, который создает отчеты на основе таймтрекинга пользователей YouGile.

https://github.com/user-attachments/assets/fa60ced2-550d-400e-8a62-42ac39a6f09e

## Как работает создание отчётов?

Бот создаёт отчёты на основе часов, записанных пользователями в графу "Факт" в стикере "Таймтрекинг" в задачах на доске YouGile.

Например, вы записали 8 часов в графу "Факт". После этого, ваш коллега заменил значение на 12 часов. В итоге, бот считает, что по этой задаче вы записали 8 часов, а ваш коллега - 4 часа. Если вы после этого добавите еще часов, бот суммирует их вам и так далее.

Бот читает журналы задач через [REST API v2](https://yougile.com/api). При сбросе факта до нуля прежнее значение вычитается у того, кто его сбросил. Ключу нужен доступ ко всем проектам, которые должны попасть в отчёт.

Первая синхронизация (в том числе после перехода на выборочный опрос) может занять более 20 минут на 1000 задач. Через пять минут после каждой синхронизации бот запрашивает список задач. Журналы он читает только для новых задач, при изменении значений таймтрекинга или если с последней проверки прошло 24 часа. Если между опросами значения вернулись к прежним, правки могут попасть в отчёт только после суточной проверки. Отчёт дождётся окончания текущей синхронизации.

Храните каталог `data/` на постоянном томе с ограниченным доступом: YouGile хранит журнал только год. При смене ключа или адреса API создаётся отдельная база. Отчёты за периоды, начинающиеся раньше доступной истории, не формируются.

Этот бот был создан как раз из-за странной (_субоптимальной_) реализации таймтрекинга в YouGile.

## Развёртывание с помощью Docker (рекомендуется)

Доступны сборки для архитектур `linux/amd64` и `linux/arm64`.

Запишите переменные ниже в закрытый файл `.env`. При обновлении безопасно удалите старые `credentials.txt` и `db.json`: они могут содержать пароль и ключ сессии.

Чтобы запустить бота, используйте команду:

```bash
docker run \
  --name yougile-bot \
  --env-file .env -v yougile-data:/app/data \
  m4l3vich/yougile-timetracking-bot
```

Обязательные переменные окружения:

| Variable          | Description                                                                            |
| ----------------- | -------------------------------------------------------------------------------------- |
| **TG_TOKEN** | Токен бота Telegram. Бота можно создать с помощью [@BotFather](https://t.me/BotFather) |
| **YG_API_KEY** | API-ключ компании из конфигуратора YouGile |

Дополнительные переменные:

- **TG_WHITELIST**: Разделенный запятой список ID пользователей Telegram, которым будет доступен этот бот.  
  Чтобы получить свой ID, можно использовать бота [@myidbot](https://t.me/myidbot).  
  Пример значения: `123456,7890`.  
  Если эта переменная не используется, бот будет доступен всем пользователям.
- **YG_API_URL**: URL сервера API YouGile.  
  В большинстве случаев, эту переменную можно не задавать.  
  Значение по умолчанию: `https://yougile.com/api-v2`
- **SOCKS5_PROXY**: Адрес SOCKS5-прокси для Telegram-бота.  
  Формат: `socks5://{user}:{pass}@{addr}:{port}` или `socks5://{addr}:{port}`

## Запуск без Docker

Для этого потребуется последняя версия [Node.js LTS](https://nodejs.org/en/download) и менеджер пакетов [PNPM](https://pnpm.io/installation).

1. Скачайте репозиторий: `git clone https://github.com/m4l3vich/yougile-timetracking-bot; cd yougile-timetracking-bot`;
2. Установите зависимости: `pnpm install`;
3. Соберите приложение: `pnpm build`;
4. Создайте файл `.env` с переменными окружения;
5. Запустите бота на Node.js 24: `pnpm start` или `node build/index.js`.
