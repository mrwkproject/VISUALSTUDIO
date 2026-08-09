/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#090b10',
        panel: '#11141b',
        line: '#252a35',
        accent: '#7c5cff',
      },
    },
  },
  plugins: [],
};
