// =============================================================================
// app/layout.tsx — корневой layout Next.js.
// Метаданные и подключение глобальных стилей. Вся логика — в page.tsx.
// =============================================================================

import type { Metadata } from "next";
import "./globals.css";
import { LangProvider } from "@/components/LangContext";

export const metadata: Metadata = {
  title: "RAGHive — локальная RAG-консоль для opencode",
  description:
    "Локальная консоль RAG: выбор папок, эмбеддер (локальный или API), индексация в Qdrant, поиск и MCP для opencode.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body>
        {/* Тема применяется ДО отрисовки, чтобы не мигало тёмным при светлой теме. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('raghive:theme')==='light')document.documentElement.dataset.theme='light'}catch(e){}",
          }}
        />
        {/* id нужен, чтобы глобальный фон из CSS вешался именно на контейнер */}
        <LangProvider>
          <div id="root-wrapper">{children}</div>
        </LangProvider>
      </body>
    </html>
  );
}
