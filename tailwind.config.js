/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Control-room palette, softened for long shifts: warm bone light mode,
        // deep calm navy dark mode, oil accent, semantic status colors.
        surface: {
          light: '#f5f4f0',
          dark: '#0e1522',
        },
        panel: {
          light: '#fbfaf7',
          dark: '#142033',
        },
        accent: {
          DEFAULT: '#f59e0b',
          strong: '#d97706',
          soft: '#fef3c7',
        },
        // Simulation palette borrowed from the GenCompl.ai reference.
        ink: '#04060c',
        bone: '#f0f1f1',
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
