import {ssoTestCallback} from "./modules/ssoTest"
import { githubCallback } from "./modules/github"
import React from "react"
import ReactDOM from "react-dom/client"

import App from "./App"
import "./index.css"
import "./components/ResourceChoice"
import "./components/DateField"

if (!ssoTestCallback() && !githubCallback()) ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
