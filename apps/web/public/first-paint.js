// Paints the page in the theme this browser showed last, before the app's own code has loaded:
// a light theme would start with a dark flash. A file of its own, because the CSP allows no
// inline scripts. Written by rememberPaint in src/lib/rememberedTheme.ts.
try {
  const paint = JSON.parse(localStorage.getItem("zeta-paint"));
  if (paint) {
    document.documentElement.style.setProperty("--zeta-color-bg", paint.bg);
    document.documentElement.style.colorScheme = paint.scheme;
    document.querySelector('meta[name="theme-color"]').content = paint.bg;
  }
} catch {
  // Storage is off or broken: start in ZETA Default.
}
