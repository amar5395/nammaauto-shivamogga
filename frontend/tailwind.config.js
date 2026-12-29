/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f0f5fa',
          100: '#dbe6f2',
          200: '#b8cee5',
          300: '#88add3',
          400: '#5386bc',
          500: '#3267a0',
          600: '#245184',
          700: '#1c406a',
          800: '#153456',
          900: '#0f2942',
          950: '#091a2b',
        },
        auto: {
          50: '#fffbeb',
          100: '#fef3c7',
          200: '#fde68a',
          300: '#fcd34d',
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706',
          700: '#b45309',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(15, 41, 66, 0.06), 0 1px 2px rgba(15, 41, 66, 0.04)',
        elevated: '0 10px 25px -5px rgba(15, 41, 66, 0.08), 0 4px 10px -4px rgba(15, 41, 66, 0.05)',
      },
    },
  },
  plugins: [],
};
