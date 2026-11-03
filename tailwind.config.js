/** Tailwind build for the public site (no theme customisation: CDN defaults).
 *  Rebuild after changing utility classes in the HTML or JS:
 *    npx tailwindcss@3.4.17 -c tailwind.config.js -i <input.css> -o assets/tailwind.css --minify
 *  where <input.css> contains the three @tailwind directives (base, components, utilities). */
module.exports = {
  content: ['./*.html', './assets/render.js', './assets/site.js'],
  theme: { extend: {} },
  plugins: [],
};
