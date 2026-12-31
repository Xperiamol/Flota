# 自行部署 Flota

Flota 自部署版会把一份笔记保存在你自己的服务器上，浏览器和手机都能打开。
同一台服务器也可以作为桌面版和安卓版的同步目标。

## 需要什么

- 一台能运行 Docker Compose 的服务器。
- 一个已经指向这台服务器的域名，服务器的 80 和 443 端口可以访问。

## 五分钟装好

```sh
git clone https://github.com/Xperiamol/Flota.git
cd Flota/server
cp .env.example .env
```

编辑 `.env`，填写 `FLOTA_DOMAIN` 和至少 10 个字符的 `FLOTA_PASSWORD`，然后运行：

```sh
docker compose up -d --build
```

在浏览器打开 `https://你的域名`，输入刚设置的密码。

## 在 iPhone 上使用

用 Safari 打开站点，点「分享」→「添加到主屏幕」。这是网页应用，不需要上架 App Store。

## 连接桌面版和安卓版

在 Flota 设置里的同步页面填写：

- 地址：`https://你的域名/dav`
- 用户名：`flota`
- 密码：上面设置的 `FLOTA_PASSWORD`
- 同步目录：保持 `/Flota/`

## 备份与更新

备份前先停服务，打包 `data` 目录，再启动服务：

```sh
docker compose stop
tar -czf flota-data-backup.tar.gz data
docker compose start
```

更新前在仓库目录拉取代码，再重新构建启动：

```sh
git pull
cd server
docker compose up -d --build
```

## 不用 Docker

需要 Node.js 22 或更高版本。在 `server` 目录安装依赖、构建网页并启动服务：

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

## 安全与数据

服务只有一个共享密码，没有多用户或独立账号。务必使用 HTTPS。
上锁笔记在服务器上仍是密文；其他笔记以普通文件保存，服务器管理员可以读取。
