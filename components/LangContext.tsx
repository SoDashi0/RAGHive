// =============================================================================
// components/LangContext.tsx — провайдер языка интерфейса.
//
// Хранит выбранный язык (localStorage) и выставляет его в lib/i18n, откуда его
// читает t(). Смена языка перерисовывает всё дерево приложения, поэтому все
// компоненты сразу показывают новый язык.
//
// Ставится в app/layout.tsx, чтобы быть выше всей страницы.
// =============================================================================

"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { Lang, setLang as setModuleLang } from "@/lib/i18n";

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

const LangContext = createContext<LangContextValue>({
  lang: "en",
  setLang: () => undefined,
});

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  // Восстанавливаем выбор из прошлого раза.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("raghive:lang");
      if (saved === "ru" || saved === "en") {
        setLangState(saved);
        setModuleLang(saved);
        document.documentElement.lang = saved;
      }
    } catch {
      // не критично
    }
  }, []);

  // Модуль i18n должен знать язык ДО отрисовки детей (t() читает его при рендере).
  setModuleLang(lang);

  function setLang(next: Lang) {
    setLangState(next);
    setModuleLang(next);
    try {
      localStorage.setItem("raghive:lang", next);
    } catch {
      // не критично
    }
    document.documentElement.lang = next;
    // Мгновенно: перезагружаем страницу, чтобы ВЕСЬ интерфейс сразу был на
    // новом языке (без «полупереведённых» состояний).
    window.location.reload();
  }

  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
}

export function useLang(): LangContextValue {
  return useContext(LangContext);
}
