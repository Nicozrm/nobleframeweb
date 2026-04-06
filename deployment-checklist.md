# 🚀 PRE-DEPLOYMENT CHECKLIST

## 🔴 KRITISCH (Muss vor Launch)

### 1. Formulare haben kein Backend
| Formular | Status | Problem |
|----------|--------|---------|
| Kontaktformular | ❌ | Daten gehen nirgendwo hin |
| Newsletter | ❌ | Nur client-side Toast, keine Datenbank |

**Lösungen:**
- **Option A:** Netlify Forms (einfachst, gratis)
- **Option B:** Formspree.io (schnell, 50 Submissions/Monat gratis)
- **Option C:** Eigenes Backend (PHP/Node)

**Quick-Fix für Launch:**
```html
<!-- In kontakt.html -->
<form action="https://formspree.io/f/YOUR_FORM_ID" method="POST">
```

---

### 2. Bilder sind Platzhalter
| Bild | Status | Quelle |
|------|--------|--------|
| Hero Workspace | ✅ | Lokal (277KB) |
| Portfolio Projekte | ❌ | Unsplash extern |
| Team Avatare | ❌ | Generierte SVGs |
| OG Image | ❌ | Existiert nicht |

**Problem:** Externe Unsplash-Bilder können langsam sein oder verschwinden.

**Lösung:**
- Portfolio-Bilder lokal speichern
- OG Image (1200x630) erstellen

---

### 3. Impressum hat Platzhalter-Daten
```
Musterstraße 123        ❌ → Echte Adresse
12345 Berlin            ❌ → Echte PLZ
DE123456789             ❌ → Echte Steuernummer
```

**⚠️ Rechtlich bindend** - Falsches Impressum = Abmahnung!

---

### 4. E-Mail-Adressen funktionieren?
- `info@nobleframe.de` → Existiert diese Mailbox?
- Oder Weiterleitung eingerichtet?

---

### 5. Domain & Hosting
| Was | Status | To-Do |
|-----|--------|-------|
| Domain | ❓ | nobleframe.de gekauft? |
| Hosting | ❓ | Netlify/Vercel/Server? |
| SSL | ❓ | Let's Encrypt automatisch? |
| DNS | ❓ | A-Record/CNAME gesetzt? |

---

## 🟡 WICHTIG (Sollte vor Launch)

### 6. Sitemap aktualisieren
**Problem:** `sitemap.xml` hat nur Platzhalter-URLs.

**Fix:**
```xml
<url>
  <loc>https://nobleframe.de/pages/impressum.html</loc>
  <lastmod>2025-04-06</lastmod>
</url>
```

---

### 7. Robots.txt anpassen
**Aktuell:** Blockt alle AI-Crawler (gut)
**Fehlt:** Sitemap-Referenz

```
Sitemap: https://nobleframe.de/sitemap.xml
```

---

### 8. Favicons für alle Geräte
**Fehlt:**
- favicon.ico (16x16, 32x32)
- apple-touch-icon.png (180x180)
- android-chrome-192x192.png
- android-chrome-512x512.png
- site.webmanifest

---

### 9. 404-Seite testen
```bash
curl https://nobleframe.de/nicht-existent
```
→ Zeigt sie `404.html` an?

---

### 10. Links prüfen
**Tool:** https://www.deadlinkchecker.com/

**Interne Links die prüfen:**
- Alle Navigation-Links
- Footer-Links
- CTA-Buttons
- Rechtliche Seiten (Impressum/Datenschutz/AGB)

---

## 🟢 OPTIONAL (Kann nach Launch)

### 11. Analytics
- Google Analytics 4?
- Matomo (self-hosted)?
- Plausible (privacy-friendly)?

**Hinweis:** Ohne Cookie-Consent nur "notwendige" Cookies!

---

### 12. Performance-Monitoring
- Lighthouse CI?
- Web Vitals Monitoring?

---

### 13. Backup-Strategie
- Git-Repo eingerichtet?
- Automatische Deployments?

---

## 🎯 EMPFOHLENE REIHENFOLGE

### Diese Woche (Kritisch)
1. ✅ Echte Impressum-Daten eintragen
2. ✅ Formular mit Formspree/Netlify verbinden
3. ✅ Domain kaufen & DNS einrichten
4. ✅ Hosting einrichten (Netlify empfohlen)

### Nächste Woche (Wichtig)
5. ✅ Portfolio-Bilder lokal speichern
6. ✅ OG Image erstellen
7. ✅ Favicons generieren
8. ✅ Sitemap aktualisieren

### Später (Optional)
9. ○ Analytics einrichten
10. ○ Performance-Monitoring

---

## 💡 EMPFEHLUNG: Netlify (Gratis-Tier)

**Warum Netlify?**
- ✅ Gratis Hosting
- ✅ Automatisches SSL
- ✅ Form-Handling eingebaut
- ✅ CDN weltweit
- ✅ Git-Integration

**Schritte:**
1. Repo auf GitHub/GitLab pushen
2. Netlify mit Repo verbinden
3. Form-Handling aktivieren
4. Custom Domain einrichten

---

## ⚡ SCHNELLER LAUNCH (Minimal)

Wenn es **sofort** live soll:

1. **Formspree** für Kontaktformular (5 Min)
2. **Echte Impressum-Daten** (5 Min)
3. **Netlify** deployen (10 Min)
4. **Domain** verbinden (DNS-Propagation ~1h)

**Gesamt: ~30 Minuten**

---

## ❓ ENTSCHEIDUNGEN NÖTIG

| Frage | Optionen |
|-------|----------|
| Wo hosten? | Netlify / Vercel / Eigen-Server |
| Domain? | nobleframe.de kaufen? |
| Formular-Backend? | Netlify Forms / Formspree / Email |
| Echt-Daten? | Adresse + Steuernummer |

Sag mir was du willst, ich richte es ein. ✍️🔥
