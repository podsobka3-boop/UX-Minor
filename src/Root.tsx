import { App as AntApp, ConfigProvider, theme } from 'antd';
import ruRU from 'antd/locale/ru_RU';
import App from './App';

// Токены из DESIGN.md, раздел 2. Только тёмная тема.
export const C = {
  page: '#1F1F22',
  frame: '#101015',
  tile: '#1B1B20',
  tile2: '#26262C',
  text: '#F1F0E1',
  muted: '#8D8C84',
  accent: '#506385',
  stone: '#B0AFA6',
  danger: '#D9776B',
};

export default function Root() {
  return (
    <ConfigProvider
      locale={ruRU}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorBgLayout: C.frame,
          colorBgContainer: C.tile,
          colorBgElevated: C.tile,
          colorText: C.text,
          colorTextSecondary: C.muted,
          colorTextPlaceholder: C.muted,
          colorBorder: C.tile2,
          colorBorderSecondary: C.tile2,
          colorFillSecondary: C.tile2,
          colorPrimary: C.accent,
          colorInfo: C.accent,
          colorWarning: C.stone,
          colorSuccess: C.accent,
          colorError: C.danger,
          fontFamily: "'Martian Mono', ui-monospace, monospace",
          fontSize: 14,
          borderRadius: 0,
          borderRadiusLG: 0,
          borderRadiusSM: 0,
          borderRadiusXS: 0,
          boxShadow: 'none',
          boxShadowSecondary: 'none',
          // светлая кнопка (color="default" variant="solid") — кремовая, как в Ref1
          colorBgSolid: C.text,
          colorBgSolidHover: '#FFFFF4',
          colorBgSolidActive: C.stone,
        },
        components: {
          Button: { primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none', fontWeight: 400, solidTextColor: C.frame },
          Modal: { contentBg: C.tile, headerBg: C.tile },
          Slider: { railBg: '#3A3A42', railHoverBg: '#44444D', railSize: 4, trackBg: C.accent, trackHoverBg: C.accent, handleColor: C.text, handleActiveColor: C.text, dotBorderColor: C.tile2 },
        },
      }}
    >
      <AntApp>
        <App />
      </AntApp>
    </ConfigProvider>
  );
}
