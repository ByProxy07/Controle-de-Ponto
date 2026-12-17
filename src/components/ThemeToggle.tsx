import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { applyTheme, readTheme, saveTheme, THEME_KEY } from "@/lib/theme";

export function ThemeToggle() {
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== THEME_KEY && event.key !== null) return;
      const next = readTheme();
      applyTheme(next);
      setTheme(next);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  return (
    <div className="theme-toolbar no-print flex justify-end px-4 py-2">
      <button
        type="button"
        aria-label="Modo escuro"
        aria-pressed={theme === "dark"}
        onClick={() => {
          const next = theme === "dark" ? "light" : "dark";
          saveTheme(next);
          setTheme(next);
        }}
        className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium hover:bg-slate-700 text-slate-100"
      >
        {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        {theme === "dark" ? "Usar modo claro" : "Usar modo escuro"}
      </button>
    </div>
  );
}
