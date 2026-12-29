/** Makes a button copy text, and say so for two seconds. */
export function copyButton(button: HTMLButtonElement, text: () => string) {
  const label = button.textContent;
  let reset = 0;
  button.addEventListener("click", async () => {
    const copied = await navigator.clipboard.writeText(text()).then(
      () => true,
      () => false,
    );
    button.textContent = copied ? "Copied" : "Couldn't copy";
    clearTimeout(reset);
    reset = window.setTimeout(() => {
      button.textContent = label;
    }, 2000);
  });
}
