// =============================================================================
// components/LangContext.tsx — провайдер языка интерфейса.
//
// Язык хранится в КОНФИГЕ (data/config.json, поле language): его знает и клиент,
// и сервер (серверные сообщения переводятся тем же словарём lib/i18n.ts).
// RootLayout читает конфиг и передаёт сюда initialLang, поэтому страница сразу
// рендерится на нужном языке, без мигания.
//
// Смена языка: сохранить в конфиг и перезагрузить страницу (мгновенный
// результат для всего интерфейса).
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

  // t() читает язык из модуля — синхронизируем перед отрисовкой детей.
  setModuleLang(lang);

  function setLang(next: Lang) {
    setLangState(next);
    setModuleLang(next);
    // Сохраняем в конфиг и перезагружаем страницу: так перерисуется всё,
    // включая серверные сообщения, которые считаются уже на сервере.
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
