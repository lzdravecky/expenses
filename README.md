# Expenses – prvý klikateľný prototyp

## Spustenie vo VS Code
1. Rozbaľ ZIP do priečinka.
2. Otvor priečinok `expenses-prototype` vo VS Code.
3. Nainštaluj rozšírenie **Live Server** (Ritwick Dey), ak ho ešte nemáš.
4. Klikni pravým tlačidlom na `index.html` → **Open with Live Server**.

Prípadne spusti v termináli v tomto priečinku:

```bash
python3 -m http.server 5173
```

A otvor `http://localhost:5173`.

## Čo už funguje
- Prepínanie mesiacov a pohľadov Život / Celkom.
- Pridávanie výdavkov: popis, suma, dátum a kategória.
- Vytváranie a úprava kategórií s vlastným mesačným budgetom.
- Automatické prepočítanie minutého, zostatku a progress barov.
- Základný graf výdavkov.
- Pridávanie pravidelných platieb a pripomienok.
- Pridávanie sporiacich a investičných fondov.
- Nastavenie voliteľných modulov.
- Ukladanie dát do localStorage prehliadača.

## Poznámky k prototypu
Toto je zatiaľ front-end demo bez databázy a bez synchronizácie medzi zariadeniami. Dáta sú uložené iba v konkrétnom prehliadači. Čísla a transakcie sú ukážkové a môžeš ich upraviť alebo vymazať. Pravidelné platby sú zatiaľ evidencia; ich automatické vytváranie transakcií a presné pravidlá účtovania dopracujeme po odsúhlasení logiky.

Na iPhone sa po nasadení na HTTPS stránku dá web pridať cez Safari → Zdieľať → Pridať na plochu. Manifest a ikona sú už pripravené ako základ PWA.
