// =============================================================================
// components/LangContext.tsx - the interface language provider.
//
// The language is stored in the CONFIG (data/config.json, field language): both
// the client and the server know it (server messages use the same
// lib/i18n.ts dictionary). RootLayout reads the config and passes initialLang
// here, so the page renders in the right language immediately, without a flash.
//
// Changing the language: save it to the config and reload the page (instant
// result for the whole interface).
// =============================================================================

"use client";

import { createContext, useContext, useState } from "react";
import { Lang, setLang as setModuleLang } from "@/lib/i18n";
import { fetchJson } from "./lib-client";

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

const LangContext = createContext<LangContextValue>({
  lang: "en",
  setLang: () => undefined,
});

export function LangProvider({
  initialLang,
  children,
}: {
  initialLang: Lang;
  children: React.ReactNode;
}) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  // t() reads the language from the module - sync it before rendering children.
  setModuleLang(lang);

  function setLang(next: Lang) {
    setLangState(next);
    setModuleLang(next);
    // Save to the config and reload: that re-renders everything, including
    // server messages, which are computed on the server.
    void fetchJson("/api/config", {
      method: "PUT",
      body: JSON.stringify({ language: next }),
    })
      .catch(() => undefined)
      .finally(() => window.location.reload());
  }

  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
}

export function useLang(): LangContextValue {
  return useContext(LangContext);
}
