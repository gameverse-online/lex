# LEXICHAIN PRIME v2.0

Игра в английские слова по цепочке + огромный словарь Oxford CEFR A1–C2 (EN → RU / TJ).

## Оплата на карту (Alif Mobi / Dushanbe City / Корти Милли)
Откройте `app.js` и впишите свои реквизиты в самом верху:
```js
const PAYMENT_CARD_NUMBER = "992900000000";
const PAYMENT_CONTACT = "WhatsApp / Instagram / телефон";
const CODE_SECRET = "LEXICHAIN_PRIME_2026";
```
Для генерации одноразовых кодов `+5 / +15 / +50` запустите `python3 generate_codes.py` — и отправляйте код игроку после получения перевода.

## Вход через Google
В `app.js` вставьте свой OAuth Client ID в `GOOGLE_CLIENT_ID`.
