// =============================================================================
// app/layout.tsx - the Next.js root layout.
// Metadata and global styles. All logic lives in page.tsx.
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
  // The language comes from the config (on first run it is the system one)
  // and is set in i18n right away: the server HTML renders in that language.
  const config = await loadConfig();
  setLang(config.language);

  return (
    <html lang={config.language} suppressHydrationWarning>
      <body>
        {/* The theme is applied BEFORE paint so light mode does not flash dark. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('raghive:theme')==='light')document.documentElement.dataset.theme='light'}catch(e){}",
          }}
        />
        {/* The id lets the global CSS background attach to this container */}
        <LangProvider initialLang={config.language}>
          <div id="root-wrapper">{children}</div>
        </LangProvider>
      </body>
    </html>
  );
}
