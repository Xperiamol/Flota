# 自行部署 Flota

把 Flota 装到自己的服务器上，用浏览器打开；桌面版和安卓版也可以拿它当同步服务器，几边看到的是同一份笔记。

| 打开方式 | 看到的界面 |
| --- | --- |
| 电脑浏览器 | 完整版，与桌面版同一套界面：笔记、待办、画布、时间轴、日历、AI |
| 手机浏览器 | 轻量版：读写笔记、管待办，支持离线 |

电脑上想用轻量版，打开 `https://你的域名/?light`。

## 需要什么

- 一台能运行 Docker Compose 的服务器，x86 和 ARM 都可以。运行时占用约 100 MB 内存；镜像展开后约 900 MB。
- 一个已经指向这台服务器的域名，服务器的 80 和 443 端口可以访问。

## 五分钟装好

```sh
git clone https://github.com/Xperiamol/Flota.git
cd Flota/server
cp .env.example .env
```

编辑 `.env`，填写 `FLOTA_DOMAIN` 和至少 10 个字符的 `FLOTA_PASSWORD`，然后运行：

```sh
docker compose up -d
```

这会下载已经打包好的镜像。启动后在浏览器打开 `https://你的域名`，输入刚设置的密码。

AI 在「设置 → AI」里填自己的模型地址和密钥，请求由你的服务器发出。

## 在 iPhone 上使用

用 Safari 打开站点，点「分享」→「添加到主屏幕」。这是网页应用，不需要上架 App Store。

## 连接桌面版和安卓版

在 Flota 设置里的同步页面填写：

- 地址：`https://你的域名/dav`
- 用户名：`flota`
- 密码：上面设置的 `FLOTA_PASSWORD`
- 同步目录：保持 `/Flota/`

## 提醒与时区

待办到期时，打开着的完整版会在右上角弹出提醒；在「设置 → 待办」打开「系统通知」，页面在后台时也能收到。

“今天”和 AI 定时任务按最近打开的电脑浏览器的时区计算，也可以用环境变量 `TZ` 固定，例如 `Asia/Shanghai`。

## 目前只在桌面版提供

长期记忆、自定义组件、密码箱、插件、桌面小窗、全局快捷键、语音转文字、Obsidian 导入导出。

## 备份与更新

备份前先停服务，打包 `data` 目录，再启动服务：

```sh
docker compose stop
tar -czf flota-data-backup.tar.gz data
docker compose start
```

更新时在 `server` 目录下载新镜像，再重新启动：

```sh
docker compose pull
docker compose up -d
```

想固定在某个版本，在 `.env` 里写 `FLOTA_VERSION=版本号`。

## 自己构建镜像

镜像下载慢，或者改过代码时，可以在服务器上构建。需要约 3 GB 可用内存（物理内存加 swap）和 10 GB 以上空闲磁盘：

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

## 不用 Docker

需要 Node.js 22 或更高版本。下面的步骤运行轻量版和同步服务；完整版还需要编译 Rust 模块，推荐用 Docker。

在 `server` 目录安装依赖、构建网页并启动服务：

```sh
npm install
npm run build
FLOTA_PASSWORD='至少十个字符' FLOTA_DATA=./data npm start
```

没有 HTTPS 时，离线使用和解锁笔记不可用；在 `localhost` 上开发不受此限制。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `FLOTA_PASSWORD_FILE` | 无 | 从文件读取密码；设置后优先于 `FLOTA_PASSWORD` |
| `FLOTA_PASSWORD` | 无 | 登录和 WebDAV 密码，至少 10 个字符 |
| `FLOTA_USER` | `flota` | WebDAV 用户名 |
| `PORT` | `8787` | 服务端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `FLOTA_DATA` | `./data` | 数据目录 |
| `FLOTA_FOLDER` | `Flota` | 同步目录名，前后斜杠会被去掉 |
| `FLOTA_TRUST_PROXY` | `0` | 仅在可信反向代理后设为 `1` |
| `FLOTA_MAX_UPLOAD_MB` | `200` | 单个上传文件大小上限（MB） |
| `FLOTA_SESSION_DAYS` | `90` | 登录有效天数 |
| `FLOTA_FULL` | `1` | 设为 `0` 关闭完整版，电脑浏览器也使用轻量版 |
| `TZ` | 跟随浏览器 | 固定时区，例如 `Asia/Shanghai` |

## 安全与数据

适合一个人用：整个服务共用一个密码，知道密码的人能看到全部笔记，也能在设置里看到 AI 密钥。请用足够长的密码，并保持 HTTPS。
上锁笔记在服务器上仍是密文；其他笔记以普通文件保存，服务器管理员可以读取。
