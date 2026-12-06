// Конфигурация Next.js.
// Почему почти пусто: все настройки делаются внутри приложения,
// а не через сборщик — так проект проще довайбкодить.
//
// devIndicators: false — выключаем встроенный индикатор Next в углу экрана
// (английские Route/Bundler/Preferences). Вместо него у нас своя плашка
// с версией RAGHive и кнопкой обновления (components/VersionBadge.tsx).
const nextConfig = {
  devIndicators: false,
  async headers() {
    return [];
  },
};

export default nextConfig;
