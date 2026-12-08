import { createRoot } from "react-dom/client";
import Site from "./site";

const root = document.getElementById("forecast");
createRoot(root).render(<Site section={root.dataset.section} />);
