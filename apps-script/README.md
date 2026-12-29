# Objednávkový backend (Google Apps Script)

`Code.gs` je produkčný skript objednávok (Sheet `SIGEL Web Audit Orders`, notifikácie na sigelsro@gmail.com,
CRM export `?action=orders`), doplnený o:

- **dopyty** (`kind: "inquiry"`, napr. Company Intelligence) → vlastný hárok `SIGEL Inquiries`, nemiešajú sa s objednávkami ani s CRM,
- **honeypot**: vyplnené pole `website_extra` (boty) sa neuloží,
- **CRM token zo Script Properties** (`EXPORT_TOKEN`) namiesto hodnoty v kóde. Repo je verejné, token v ňom nesmie byť. Bez nastaveného tokenu je export vypnutý,
- **záznam IČO** z ARES lookupu do hárku `SIGEL ARES Lookups` (čas, IČO, firma) – aj keď sa objednávka neodošle; jeden riadok na IČO za 6 hodín,
- záložné ceny 4 980 Kč / 199 € namiesto starých 2 490 / 99,
- **ARES lookup** (`?action=ares&ico=12345678`) pre automatické doplnenie firmy v objednávkovom formulári. Pri prvom nasadení si Google vypýta nové oprávnenie „Connect to an external service“ – povoliť.

Web posiela POST s JSON (`Content-Type: text/plain`) a objednávku ukáže ako prijatú iba po odpovedi `{"ok": true}`.

## Zľavové kupóny

Kódy sú iba v **Script Properties**, nie v kóde (repo je verejné):
`COUPONS` = `KOD=PERCENTO`, voliteľne s posledným dňom platnosti `KOD=PERCENTO@RRRR-MM-DD` (pražský čas), viac kódov oddelených bodkočiarkou, napr. `KOD1=20;KOD2=10@2026-12-31`.
Web cez `?action=coupon&code=KOD` zobrazí náhľad zľavy. Výslednú cenu pri objednávke počíta vždy server
zo základnej ceny (4 980 Kč / 199 €), takže upravený požiadavok cenu nezmení. Neplatný kód sa uloží
s poznámkou „(neplatný)“ a cena ostane plná. Do hárku pribudnú stĺpce `coupon`, `discountPercent`, `priceBeforeDiscount`.

## Nasadenie

1. Apps Script projekt → ⚙️ **Project Settings → Script Properties → Add script property**:
   `EXPORT_TOKEN` = nový náhodný reťazec (napr. 32 znakov). Rovnaký token nastav v CRM importe.
2. Editor → obsah `Code.gs` nahraď týmto súborom → Uložiť.
3. **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy** (URL ostane rovnaká).

## Overenie

- `…/exec` v prehliadači → `{"ok":true,"service":"SIGEL Web Audit Orders",…}`
- `…/exec?action=orders&token=STARÝ_TOKEN` → `unauthorized`; s novým tokenom → zoznam objednávok.
- `…/exec?action=ares&ico=17428432` → `{"ok":true,"found":true,"company":"Sigel, s.r.o.",…}`
- Testovacia objednávka na webe → riadok v `SIGEL Web Audit Orders` + mail.
