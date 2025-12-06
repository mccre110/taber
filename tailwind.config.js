/** @type {import('tailwindcss').Config} */
export default {
  content: [
    // Include all relevant files for the extension
    "./**/*.{html,js,ts,jsx,tsx,mdx}",
    // Exclude node_modules and dist
    "!./node_modules/**",
    "!./dist/**"
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};

