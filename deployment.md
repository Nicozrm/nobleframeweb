# 🚀 Deployment Guide — NobleFrame Website

## Schnellstart (5 Minuten)

```bash
# 1. Alle Dateien auf Server hochladen
rsync -avz --exclude='.DS_Store' ./ user@server:/var/www/nobleframe.de/

# 2. Server konfigurieren (siehe unten)

# 3. SSL aktivieren
# Let's Encrypt empfohlen
```

---

## Detaillierte Anleitung

### 1. Server-Vorbereitung

#### Voraussetzungen
- VPS/Server mit Ubuntu 22.04+
- Nginx oder Apache
- SSL-Zertifikat (Let's Encrypt)

#### Nginx-Konfiguration
```nginx
server {
    listen 80;
    server_name nobleframe.de www.nobleframe.de;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name nobleframe.de www.nobleframe.de;

    # SSL-Zertifikate
    ssl_certificate /etc/letsencrypt/live/nobleframe.de/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nobleframe.de/privkey.pem;

    # Sicherheits-Header
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Gzip-Kompression
    gzip on;
    gzip_vary on;
    gzip_types text/plain text/css text/xml application/json application/javascript application/rss+xml;

    # Cache-Header für statische Assets
    location ~* \.(css|js|jpg|jpeg|png|gif|ico|svg|woff|woff2)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Service Worker nicht cachen
    location = /sw.js {
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }

    root /var/www/nobleframe.de;
    index index.html;

    # SPA-Routing (404.html für alle Routen)
    location / {
        try_files $uri $uri/ /index.html;
    }

    # 404-Seite
    error_page 404 /404.html;
}
```

---

### 2. Dateien hochladen

#### Option A: SFTP/SCP
```bash
# Verbinden
sftp user@server

# Hochladen
put -r ./nobleframe-relaunch/* /var/www/nobleframe.de/
```

#### Option B: Rsync (empfohlen)
```bash
rsync -avz --delete \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='*.md' \
  ./nobleframe-relaunch/ user@server:/var/www/nobleframe.de/
```

#### Option C: Git
```bash
# Auf Server
cd /var/www/nobleframe.de
git clone https://github.com/user/nobleframe.git .
```

---

### 3. SSL-Zertifikat (Let's Encrypt)

```bash
# Certbot installieren
sudo apt update
sudo apt install certbot python3-certbot-nginx

# Zertifikat erstellen
sudo certbot --nginx -d nobleframe.de -d www.nobleframe.de

# Auto-Renewal testen
sudo certbot renew --dry-run
```

---

### 4. Post-Deployment Tests

#### Manuelle Tests
- [ ] Homepage lädt < 2 Sekunden
- [ ] Mobile Navigation funktioniert
- [ ] Kontaktformular validiert
- [ ] 404-Seite wird angezeigt
- [ ] Service Worker registriert (DevTools → Application)

#### Online-Tools
```
Lighthouse:       https://pagespeed.web.dev/
SSL-Test:         https://www.ssllabs.com/ssltest/
Mobile-Friendly:  https://search.google.com/test/mobile-friendly
Rich Results:     https://search.google.com/test/rich-results
Structured Data:  https://validator.schema.org/
```

---

### 5. Google Search Console

1. **Property hinzufügen:**
   - https://search.google.com/search-console

2. **Sitemap einreichen:**
   ```
   https://nobleframe.de/sitemap.xml
   ```

3. **Robots.txt prüfen:**
   ```
   https://nobleframe.de/robots.txt
   ```

---

## 🔧 Fehlerbehebung

### Service Worker wird nicht registriert
- Prüfen: `sw.js` liegt im Root-Verzeichnis
- HTTPS ist erforderlich für SW
- DevTools → Application → Service Workers

### 404-Seite wird nicht angezeigt
- Nginx: `error_page 404 /404.html;`
- Apache: `ErrorDocument 404 /404.html`

### Fonts laden nicht
- CORS-Header prüfen
- `Access-Control-Allow-Origin: *` für Fonts

### Bilder laden nicht
- Pfade prüfen: `./images/` vs `/images/`
- Case-Sensitivity auf Linux-Servern beachten

---

## 📊 Monitoring

### Uptime-Monitoring (empfohlen)
- UptimeRobot (kostenlos)
- Pingdom
- Better Uptime

### Performance-Monitoring
- Google Analytics 4
- Core Web Vitals Report (Search Console)
- SpeedCurve oder Calibre

---

## 🔄 Updates deployen

```bash
# 1. Lokale Änderungen machen
# 2. Testen (lokal)
# 3. Hochladen
rsync -avz --delete ./nobleframe-relaunch/ user@server:/var/www/nobleframe.de/

# 4. Service Worker Cache busten (Version bump in sw.js)
# 5. Live-Test
```

---

**Fragen?** → info@nobleframe.de

*Letzte Aktualisierung: 2026-04-06*
