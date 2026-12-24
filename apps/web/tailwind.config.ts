import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        soot: { 950: '#0b0e0e', 900: '#121717', 800: '#1b2221', 700: '#2a3331', 600: '#404b47' },
        bone: { DEFAULT: '#ece2ca', dim: '#b9b29d', deep: '#d8caa6' },
        ink: { DEFAULT: '#231a13', soft: '#584835' },
        ember: { DEFAULT: '#f0823f', deep: '#b84c18' },
        witch: { DEFAULT: '#97d67c', deep: '#2f6a35' },
        blood: { DEFAULT: '#e2604d', deep: '#8f2318' },
      },
      fontFamily: {
        display: ['"IM Fell Double Pica"', 'Georgia', 'serif'],
        caps: ['"IM Fell Double Pica SC"', 'Georgia', 'serif'],
        sans: ['"Alegreya Sans"', 'system-ui', 'sans-serif'],
      },
      borderRadius: { DEFAULT: '3px' },
    },
  },
  plugins: [],
};

export default config;
