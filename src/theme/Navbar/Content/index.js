import React from "react";
import NavbarContent from "@theme-original/Navbar/Content";
import {useHistory, useLocation} from "@docusaurus/router";

// The mobile docs sidebar opens the document tree, hiding navbar dropdowns.
// Keep language selection available directly in the navbar on every docs page.
export default function NavbarContentWithLanguage() {
  const history = useHistory();
  const {pathname} = useLocation();
  const spanish = /^\/(?:es\/)?docs-es(?:\/|$)/.test(pathname);
  return (
    <>
      <NavbarContent />
      <label className="docs-mobile-language">
        <span>{spanish ? "Idioma" : "Language"}</span>
        <select
          aria-label={spanish ? "Idioma de la documentación" : "Documentation language"}
          value={spanish ? "es" : "en"}
          onChange={(event) => history.push(event.target.value === "es" ? "/docs-es/intro" : "/docs/intro")}
        >
          <option value="en">English</option>
          <option value="es">Español</option>
        </select>
      </label>
    </>
  );
}
