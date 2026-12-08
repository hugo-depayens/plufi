# Настройка VPS

Гайд под **Ubuntu 22.04 или 24.04**, подключение с Windows через PowerShell. После него:

- вход в сервер только по SSH-ключу и только под своим пользователем;
- root по SSH закрыт, а права root берутся командой `sudo -i`;
- включены файрвол, fail2ban и автоматические обновления безопасности;
- установлен Docker, Caddy раздаёт HTTPS, а пуш в `main` на GitHub сам выкатывает новую версию.

В примерах ваш пользователь называется `server`, а IP сервера — `203.0.113.10`. Подставьте свои.

Сервер общий: на нём будут жить разные проекты, каждый в своей папке `/opt/<проект>` и на своём локальном порту, а HTTPS для всех делает один Caddy. Plufi — первый из них.

> Главное правило: пока не проверили вход под новым пользователем **в отдельном окне**, не закрывайте окно, где вы под root. Так вы не потеряете доступ к серверу.

---

## 1. SSH-ключ на вашем компьютере (Windows)

Проверьте, есть ли ключ:

```powershell
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub
```

Если файла нет, создайте ключ. Парольную фразу лучше задать: она защитит ключ, если ноутбук украдут.

```powershell
ssh-keygen -t ed25519 -C "my-laptop"
```

## 2. Первый вход под root

Пароль root обычно приходит от хостера на почту или виден в панели.

```powershell
ssh root@203.0.113.10
```

Дальше команды выполняются **на сервере**:

```bash
apt update && apt full-upgrade -y
timedatectl set-timezone Asia/Tashkent
```

Если ядро обновилось, перезагрузите сервер: `reboot`. Затем зайдите снова.

## 3. Свой пользователь с sudo

```bash
adduser server            # задайте пароль: он нужен для sudo, держите его в менеджере паролей
usermod -aG sudo server
```

## 4. Ключ для нового пользователя

Выполните **на своём компьютере**, в новом окне PowerShell. Сервер спросит пароль `server` из шага 3.

```powershell
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub | ssh server@203.0.113.10 "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

## 5. Проверка: вход по ключу и `sudo -i`

Тоже в **отдельном окне**:

```powershell
ssh server@203.0.113.10
```

Пароль спрашиваться не должен (кроме парольной фразы ключа, если вы её задали). На сервере:

```bash
sudo -i        # спросит пароль server
whoami         # должно быть: root
exit
```

Если всё так, двигаемся дальше. Если нет, не трогайте SSH и разберитесь сначала с ключом.

## 6. Закрываем root и пароли в SSH

Под root или после `sudo -i` создайте файл с настройками:

```bash
cat > /etc/ssh/sshd_config.d/00-hardening.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AllowUsers server
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
EOF
```

Префикс `00-` важен. sshd берёт первое встреченное значение настройки, а образы хостеров часто кладут `50-cloud-init.conf` с `PasswordAuthentication yes`. Наш файл читается раньше и побеждает.

Проверьте конфиг и перезапустите SSH:

```bash
sshd -t && systemctl restart ssh
```

Не закрывая текущее окно, проверьте в новом:

```powershell
ssh server@203.0.113.10     # пускает
ssh root@203.0.113.10       # Permission denied
```

Дополнительно можно заблокировать пароль root. Команда `sudo -i` продолжит работать, потому что она спрашивает пароль `server`.

```bash
passwd -l root
```

## 7. Файрвол

На минимальных образах Debian ufw нет, сначала поставьте его. Порядок важен: сначала разрешить SSH, потом `ufw enable`, иначе отрежете себе доступ.

```bash
apt update && apt install -y ufw
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
ufw status
```

Docker публикует порты мимо ufw. Поэтому в `docker-compose.yml` Plufi порты привязаны к `127.0.0.1`, и снаружи их не видно. Наружу смотрит только веб-сервер на 80 и 443 (Caddy, настроим при деплое).

## 8. Защита от перебора и автообновления

```bash
apt install -y fail2ban unattended-upgrades python3-systemd
# На Debian нет /var/log/auth.log, поэтому fail2ban читает журнал systemd
printf '[sshd]\nenabled = true\nbackend = systemd\n' > /etc/fail2ban/jail.d/sshd.local
systemctl enable --now fail2ban
dpkg-reconfigure -plow unattended-upgrades   # ответьте Yes
fail2ban-client status sshd                  # джейл sshd включён по умолчанию
```

## 9. Swap (если памяти 1–2 ГБ)

Сборка Docker-образа на маленьком сервере может упереться в память.

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile
mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -h
```

## 10. Docker

Ставим из официального репозитория Docker:

```bash
apt install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
. /etc/os-release   # $ID будет debian или ubuntu
curl -fsSL https://download.docker.com/linux/$ID/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
apt update
apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker run --rm hello-world
```

Команды сами подставляют `debian` или `ubuntu`, смотря на какой системе сервер.

DNS хостера часто долго помнит, что свежего домена «не существует», и тогда контейнеры его не видят. Чтобы не ждать, дайте Docker публичные DNS (если файл `/etc/docker/daemon.json` уже есть, допишите в него ключ `dns`, а не перезаписывайте):

```bash
echo '{ "dns": ["1.1.1.1", "8.8.8.8"] }' > /etc/docker/daemon.json
systemctl restart docker
```

Docker удобно запускать из-под `sudo -i`. Если добавить `server` в группу `docker`, учтите: это фактически права root без пароля.

## 11. Короткий вход с компьютера

Добавьте в файл `%USERPROFILE%\.ssh\config` (если его нет, создайте):

```
Host server
    HostName 203.0.113.10
    User server
    IdentityFile ~/.ssh/id_ed25519
```

После этого для входа достаточно `ssh server`.

## 12. Учётка для друга

Другу — свой пользователь и свой ключ. Без `sudo` и без группы `docker`, тогда он может учиться и экспериментировать, не задевая ваши проекты.

Пусть он создаст ключ у себя (шаг 1) и пришлёт вам **публичную** часть, файл `id_ed25519.pub`. Под `sudo -i`:

```bash
adduser --disabled-password --gecos "" friend
install -d -o friend -g friend -m 700 /home/friend/.ssh
echo 'ssh-ed25519 AAAA...ключ_друга...' > /home/friend/.ssh/authorized_keys
chown friend:friend /home/friend/.ssh/authorized_keys && chmod 600 /home/friend/.ssh/authorized_keys
```

Добавьте его в `AllowUsers` в `/etc/ssh/sshd_config.d/00-hardening.conf` (через пробел, например `AllowUsers server ci friend`) и выполните `sshd -t && systemctl restart ssh`. Он заходит так: `ssh friend@203.0.113.10`.

**Docker для друга без root.** Обычная группа `docker` — это права root. Вместо неё дайте ему rootless Docker: контейнеры работают от его имени и не видят ваши.

```bash
apt install -y uidmap docker-ce-rootless-extras
loginctl enable-linger friend      # его контейнеры живут, даже когда он вышел
```

Дальше уже он сам под своим пользователем:

```bash
dockerd-rootless-setuptool.sh install
echo 'export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock' >> ~/.bashrc && . ~/.bashrc
docker run --rm hello-world
```

Если его проекту нужен домен, вы добавляете блок в Caddyfile (шаг 13) с прокси на его порт, например `reverse_proxy 127.0.0.1:9000`. Порты ниже 1024 rootless Docker открыть не может, поэтому пусть слушает высокий порт на `127.0.0.1`.

Когда будете готовы доверить больше, дайте `usermod -aG sudo friend`. Это уже полный доступ к серверу.

---

# Деплой Plufi и автодеплой из GitHub

Как это устроено:

1. Вы пушите в ветку `main` на GitHub.
2. GitHub Actions прогоняет тесты, собирает Docker-образ и кладёт его в GitHub Container Registry (`ghcr.io/<владелец>/plufi`).
3. Workflow заходит на сервер по SSH под отдельным пользователем `ci` и запускает `/opt/plufi/deploy.sh`. Скрипт делает бэкап базы, скачивает новый образ, перезапускает приложение и ждёт, пока оно ответит на `/healthz`.

HTTPS для всех ваших проектов на сервере делает один общий Caddy. Plufi слушает только `127.0.0.1:8090`, поэтому другие проекты он не задевает.

Понадобятся:

- **Домен** с A-записью на IP сервера, например `plufiapi.zoxir.uz`. Telegram открывает Mini App только по HTTPS. Пока домен не заработал, бот всё равно отвечает: он работает через long polling и сам переходит на webhook, когда домен начнёт открываться.
- **Токен бота** от @BotFather.
- **Пароль доступа**, который вы раздадите людям.
- **Репозиторий на GitHub** с кодом Plufi.

## 13. Caddy: HTTPS для всех проектов

Ставим из официального репозитория Caddy:

```bash
apt install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy
```

Откройте `/etc/caddy/Caddyfile` (`nano /etc/caddy/Caddyfile`) и замените содержимое. Каждый следующий проект — ещё один такой блок со своим доменом и портом.

```
plufiapi.zoxir.uz {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8090
}
```

```bash
systemctl reload caddy
```

Сертификат Let's Encrypt Caddy получит сам, как только A-запись домена начнёт указывать на сервер. Как идут дела, видно в `journalctl -u caddy -f`.

**Если DNS в Cloudflare.** Заведите A-запись `plufiapi` с IP сервера и сначала поставьте её в режим **DNS only** (серое облако). Так Caddy спокойно получит сертификат. Если потом захотите включить проксирование (оранжевое облако), в **SSL/TLS** выберите режим **Full (strict)**. В режиме Flexible сайт уйдёт в бесконечный редирект.

Проверка с компьютера: `curl https://plufiapi.zoxir.uz/healthz` должен вернуть `ok`. До первого деплоя Plufi Caddy будет отвечать ошибкой 502, это нормально.

## 14. Пользователь `ci` для GitHub

GitHub заходит на сервер не под вашим `server`, а под отдельным пользователем `ci` без пароля. Он один на все проекты: каждый проект выкатывается в свою папку `/opt/<проект>`.

Честно о правах: группа `docker` даёт фактически root. Поэтому ключ `ci` храните только в секретах GitHub и нигде больше.

```bash
adduser --disabled-password --gecos "" ci
usermod -aG docker ci
install -d -o ci -g ci -m 750 /opt/plufi    # для следующего проекта: /opt/<имя>
```

Пустите `ci` в SSH: в `/etc/ssh/sshd_config.d/00-hardening.conf` поправьте строку на

```
AllowUsers server ci
```

и выполните `sshd -t && systemctl restart ssh`.

Ключ для GitHub создайте **на своём компьютере**. Это отдельный ключ без парольной фразы, только для автодеплоя. Один ключ подходит для всех ваших репозиториев.

```powershell
ssh-keygen -t ed25519 -N '""' -C "github-ci" -f $env:USERPROFILE\.ssh\github_ci
Get-Content $env:USERPROFILE\.ssh\github_ci.pub
```

На сервере добавьте этот публичный ключ пользователю `ci`. Префикс `restrict` запрещает с этим ключом проброс портов, агента и терминал.

```bash
install -d -o ci -g ci -m 700 /home/ci/.ssh
echo 'restrict ssh-ed25519 AAAA...ваш_ключ... github-ci' > /home/ci/.ssh/authorized_keys
chown ci:ci /home/ci/.ssh/authorized_keys && chmod 600 /home/ci/.ssh/authorized_keys
```

Проверьте с компьютера:

```powershell
ssh -i $env:USERPROFILE\.ssh\github_ci ci@203.0.113.10 "docker ps"
```

## 15. `.env` на сервере

```bash
nano /opt/plufi/.env
```

```
BOT_TOKEN=123456:ABC...
BOT_MODE=auto
WEBHOOK_URL=https://plufiapi.zoxir.uz
WEBHOOK_SECRET=<длинная случайная строка>
WEBAPP_URL=https://plufiapi.zoxir.uz
ADMIN_USERNAMES=takedzo
ACCESS_PASSWORD=<пароль для друзей>
POSTGRES_PASSWORD=<длинная случайная строка>
DEV_MODE=false
```

Случайные строки удобно сгенерировать прямо на сервере: `openssl rand -hex 32`.

```bash
chown ci:ci /opt/plufi/.env && chmod 600 /opt/plufi/.env
```

`POSTGRES_PASSWORD` задаётся один раз при первом запуске базы. Если поменять его позже в `.env`, пароль внутри Postgres сам не изменится.

## 16. Настройки репозитория на GitHub

Сначала узнайте «отпечаток» сервера. Его нужно сохранить в GitHub, чтобы workflow не подключился к подменённому серверу.

```powershell
ssh-keyscan -t ed25519 203.0.113.10
```

Сверьте его с тем, что показывает сам сервер: `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` на сервере и `ssh-keyscan -t ed25519 203.0.113.10 | ssh-keygen -lf -` на компьютере должны выдать одинаковый SHA256.

Дальше в репозитории на GitHub:

1. **Settings → Environments → New environment**, имя `production`. В нём в разделе **Environment secrets** добавьте два секрета:

   | Секрет | Значение |
   | --- | --- |
   | `DEPLOY_SSH_KEY` | содержимое файла `github_ci`, приватный ключ целиком вместе со строками BEGIN и END |
   | `DEPLOY_KNOWN_HOSTS` | строка из `ssh-keyscan` выше |

2. **Settings → Secrets and variables → Actions → вкладка Variables → New repository variable**:

   | Переменная | Значение |
   | --- | --- |
   | `DEPLOY_HOST` | IP или домен сервера |
   | `DEPLOY_USER` | `ci`; это значение по умолчанию, можно не заводить |
   | `DEPLOY_PATH` | `/opt/plufi`; тоже по умолчанию |

   По `DEPLOY_HOST` workflow понимает, что сервер настроен. Пока этой переменной нет, деплой пропускается, а тесты и сборка работают.

В окружении `production` можно включить **Required reviewers**. Тогда каждый деплой будет ждать вашей кнопки «Approve».

## 17. Первый деплой

1. Запушьте код в `main` или запустите workflow вручную: **Actions → ci-cd → Run workflow**.
2. Дождитесь зелёных шагов `test`, `image` и `deploy`.
3. Проверьте, что сайт отвечает: `https://plufiapi.zoxir.uz/healthz` должен вернуть `ok`.
4. Напишите боту `/start`. Вы как @takedzo сразу получите доступ, а в Настройках появится «Админ-панель».
5. В @BotFather поставьте аватарку: `/setuserpic` и файл `docs/brand/plufi-avatar.png`.

Полезное на сервере (под `sudo -i`):

```bash
cd /opt/plufi
docker compose ps                       # что запущено
docker compose logs -f app              # логи приложения
ls backups/                             # бэкапы базы перед каждым деплоем (хранятся последние 14)
```

**Откат на прошлую версию.** В GitHub откройте **Actions**, найдите последний удачный прошлый запуск и нажмите **Re-run jobs**. Или прямо на сервере:

```bash
sh /opt/plufi/deploy.sh ghcr.io/<владелец>/plufi:<sha нужного коммита>
```

**Восстановление базы из бэкапа:**

```bash
cd /opt/plufi
gunzip -c backups/plufi-YYYYMMDD-HHMMSS.sql.gz | docker compose exec -T db psql -U plufi -d plufi
```

Восстанавливать лучше в пустую базу: после `docker compose down -v` (команда удаляет текущие данные!) и `docker compose up -d db`.
