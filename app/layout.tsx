// =============================================================================
// app/layout.tsx — корневой layout Next.js.
// Метаданные и подключение глобальных стилей. Вся логика — в page.tsx.
// =============================================================================

import type { Metadata } from "next";
import "./globals.css";
import { LangProvider } from "@/components/LangContext";
import { loadConfig } from "@/lib/config";
import { setLang } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "RAGHive — локальная RAG-консоль для opencode",
  description:
    "Локальная консоль RAG: выбор папок, эмбеддер (локальный или API), индексация в Qdrant, поиск и MCP для opencode.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Язык берём из конфига (при первом запуске там язык системы) и сразу
  // выставляем в i18n: серверный HTML отрисуется на нужном языке.
  const config = await loadConfig();
  setLang(config.language);

  return (
    <html lang={config.language} suppressHydrationWarning>
      <body>
        {/* Тема применяется ДО отрисовки, чтобы не мигало тёмным при светлой теме. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('raghive:theme')==='light')document.documentElement.dataset.theme='light'}catch(e){}",
          }}
        />
        {/* id нужен, чтобы глобальный фон из CSS вешался именно на контейнер */}
        <LangProvider initialLang={config.language}>
          <div id="root-wrapper">{children}</div>
        </LangProvider>
      </body>
    </html>
  );
}
