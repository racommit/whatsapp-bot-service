function parseRupiah(value) {
  if (value === undefined || value === null) return 0;

  const clean = String(value).replace(/[^\d]/g, "");
  if (!clean) return 0;

  let n = Number(clean);

  // backward compatibility:
  // 25 → 25000
  if (n > 0 && n < 1000) {
    n = n * 1000;
  }

  return n;
}

module.exports = { parseRupiah };
