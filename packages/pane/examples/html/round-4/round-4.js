// Puts a dark copy of every [data-twin] cell next to it, so each sheet shows light and dark side by side.
document.querySelectorAll("[data-twin]").forEach((cell) => {
  const twin = cell.cloneNode(true);
  twin.removeAttribute("data-twin");
  twin.classList.add("p-dark");
  twin.querySelectorAll("[id]").forEach((el) => el.setAttribute("id", el.id + "-dark"));
  twin.querySelectorAll("[aria-labelledby],[aria-controls]").forEach((el) => {
    for (const a of ["aria-labelledby", "aria-controls"]) if (el.hasAttribute(a)) el.setAttribute(a, el.getAttribute(a) + "-dark");
  });
  cell.after(twin);
});
