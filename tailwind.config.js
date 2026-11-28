/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Control-room palette: steel neutrals + oil accent + semantic status colors.
        surface: {
          light: '#f4f6f8',
          dark: '#0b1220',
        },
        panel: {
          light: '#ffffff',
          dark: '#111a2c',
        },
        accent: {
          DEFAULT: '#f59e0b',
          strong: '#d97706',
          soft: '#fef3c7',
        },
        status: {
          normal: '#10b981',
          warning: '#f59e0b',
          critical: '#ef4444',
        },
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        DEFAULT: '0.5rem',
        card: '0.75rem',
      },
    },
  },
  plugins: [],
};
