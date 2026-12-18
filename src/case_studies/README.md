# Případové studie

Jeden soubor = jedna studie (CZ + SK v jednom souboru). Build z něj vygeneruje
detail studie, kartu v přehledu, filtr a položku v menu.

- `status: draft`  — na živém webu se nezobrazí vůbec (ani menu, dokud není žádná publikovaná).
  Náhled: `SIGEL_DRAFTS=1 python3 src/build.py`.
- `status: published` — jde ven.
- Obrázky z reportu: `python3 tools/case_images.py report.pdf <slug> 1 2 3`
  → `/assets/case/<slug>/pN.webp`.
- `type`: firma | agentura | pred-po | segment
- `metrics`: hodnota může být `"54 → 91"` (zobrazí se jako před/po).
- `findings[].pin`: [x %, y %] na obrázku `cover` (volitelné).
- `quote`: jen se souhlasem klienta; jméno, funkce, firma.

`pinned: true` dá štúdiu na prvé miesto (hlavná karta v prehľade, homepage) bez zmeny dátumu.
