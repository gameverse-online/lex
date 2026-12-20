"""
Генератор одноразовых кодов подсказок для LEXICHAIN PRIME.
Запускается локально (бот и сервер не нужны).
"""
import secrets

CODE_SECRET = "LEXICHAIN_PRIME_2026"  # должен совпадать с CODE_SECRET в app.js

def djb2_hex6(text: str) -> str:
    h = 5381
    for ch in text:
        h = ((h * 33) ^ ord(ch)) & 0xFFFFFFFF
    return f"{h:08X}"[-6:]

def make_code(hints: int) -> str:
    nonce = secrets.token_hex(2).upper()
    sig = djb2_hex6(f"{hints}:{nonce}:{CODE_SECRET}")
    return f"LXP-{hints}-{nonce}-{sig}"

if __name__ == "__main__":
    print("=== Генератор кодов LEXICHAIN PRIME ===")
    for hints in (5, 15, 50):
        print(f"\nПакет +{hints} подсказок:")
        for _ in range(3):
            print("  ", make_code(hints))
