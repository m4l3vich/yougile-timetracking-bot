# YouGile Timetracking Bot

[![Typescript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)](https://www.typescriptlang.org/) [![Docker Hub](https://img.shields.io/badge/Docker-0db7ed?logo=docker&logoColor=white)](https://hub.docker.com/r/m4l3vich/yougile-timetracking-bot) [![JavaScript Style Guide](https://img.shields.io/badge/code_style-standard-brightgreen.svg)](https://standardjs.com) [![Docker Image Size](https://img.shields.io/docker/image-size/m4l3vich/yougile-timetracking-bot)](https://hub.docker.com/r/m4l3vich/yougile-timetracking-bot) [![Powered by puregram](https://img.shields.io/badge/puregram-24A1DE?logo=telegram&logoColor=white)](https://puregram.cool)

[На русском](README.md)

This bot helps you generate reports based on your and other users' time tracking in YouGile.

https://github.com/user-attachments/assets/fa60ced2-550d-400e-8a62-42ac39a6f09e

## How does the report generating work?

The bot is creating the reports based on the hours value set in the "Spent time" field in "Time tracking" sticker in the tasks on the board in YouGile.

For example, let's assume you set 8 hours in the "Spent time" field. After that, someone else set 12 hours in the same field. The bot will report that you spent 8 hours on this task, and the other user spent 4 hours. If you add more hours, your time will increase etc.

The bot reads [REST v2](https://yougile.com/api) task logs for all tasks visible to the API key. Resetting spent time to zero subtracts the old value from the editor's hours. Use a key with access to every relevant project.

The first scan (also after upgrading to selective polling) can take over 20 minutes per 1,000 tasks. Five minutes after each sync, the bot polls the task list and reads logs only for new tasks, changed time-tracking values, or tasks not checked for 24 hours. Edits that cancel out between polls can take until that daily check to appear. Reports wait for an active sync.

The bot retries connection failures, timeouts, HTTP 408, 429 and 5xx after 2, 4 and 8 seconds. If a scan stops, the next sync reuses completed task logs from `data/`, even after a restart. It rereads the interrupted task and publishes results only after the scan completes.

Keep `data/` private and persistent: YouGile only retains a year of history. Changing the key or API URL starts a separate database. Reports starting before available history are rejected.

This bot was created exactly because the weird (_suboptimal_) time tracking implementation in YouGIle.

## Running using Docker (recommended)

`linux/amd64` and `linux/arm64` builds are available.

Put the variables below in a private `.env` file. When upgrading, retire the old `credentials.txt` and `db.json` securely: they may contain a password and session key.

To start the bot, use this command:

```bash
docker run \
	--name yougile-bot \
  --env-file .env -v yougile-data:/app/data \
  m4l3vich/yougile-timetracking-bot
```

Required environment variables:

| Variable          | Description                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------- |
| **TG_TOKEN**      | Telegram bot token. You can create a Telegram bot using [@BotFather](https://t.me/BotFather) |
| **YG_API_KEY** | Company API key from the YouGile configurator |

Optional environment variables:

- **TG_WHITELIST**: List of Telegram User ID's of users, split by comma, that will be allowed to use this bot.  
  You can get your own user ID using [@myidbot](https://t.me/myidbot).  
  Example value: `123456,7890`.  
  If this is not set, everyone will be able to use the bot.
- **YG_API_URL**: URL for the YouGile's API server.  
  In most cases, you don't need to set this variable.  
  The default value is `https://yougile.com/api-v2`
- **SOCKS5_PROXY**: SOCKS5 proxy server address to route Telegram bot traffic through.  
  Format: `socks5://{user}:{pass}@{addr}:{port}` or `socks5://{addr}:{port}`

## Running locally

You will need latest [Node.js LTS](https://nodejs.org/en/download) and [PNPM](https://pnpm.io/installation).

1. Clone this repo: `git clone https://github.com/m4l3vich/yougile-timetracking-bot; cd yougile-timetracking-bot`
2. Install dependencies: `pnpm install`
3. Build the app: `pnpm build`
4. Create `.env` file with all the environment variables
5. Run the app with Node.js 24: `pnpm start` or `node build/index.js`
