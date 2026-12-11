/** Print one build date in the publisher's local calendar. */
export default function buildDate() {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
}
