import { Desk } from "./desk";
import { Phone } from "./phone";

const PHONE = new URLSearchParams(location.search).has("phone") || matchMedia("(pointer: coarse)").matches;

export default function App() {
  return PHONE ? <Phone /> : <Desk />;
}
