// Sets the theme before the first paint, so dark mode does not flash white. next-themes keeps it up to date.
// A file rather than an inline script, so the Content-Security-Policy in nginx.conf can refuse inline scripts.
(() => {
  const theme = localStorage.getItem("theme");
  const dark = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
})();
