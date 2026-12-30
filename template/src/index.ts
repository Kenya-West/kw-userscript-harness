// The example and the test page both contain an article or a paragraph.
const article = document.querySelector<HTMLElement>("article, p");
if (article && !document.querySelector("#kw-highlight")) {
  const button = document.createElement("button");
  button.id = "kw-highlight";
  button.type = "button";
  button.textContent = "Highlight";
  button.setAttribute("aria-pressed", "false");
  button.onclick = () => {
    const active = button.getAttribute("aria-pressed") === "false";
    button.setAttribute("aria-pressed", String(active));
    article.style.outline = active ? "3px solid #cf9011" : "";
  };
  article.before(button);
}
