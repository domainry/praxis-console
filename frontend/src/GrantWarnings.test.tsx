import React from "react"
import {it,vi,expect} from "vitest"
import {render,screen} from "@testing-library/react"
import {GrantWarnings} from "./GrantWarnings"
import {sourceModuleRequest} from "./modules/transport"
import type {IdentitySession} from "./auth-client"
vi.mock("./modules/transport",()=>({sourceModuleRequest:vi.fn()}))
it("checks only authorized scopes and proactively links to grant warnings",async()=>{
 const session={permissions:["secret.tenant.manage"]} as IdentitySession
 const route={module:{owner_service:"praxis-secret"}}
 const routes=new Map([["/secrets/mine",route],["/secrets/tenant",route]])
 vi.mocked(sourceModuleRequest).mockResolvedValue(new Response(null,{headers:{"Praxis-Grant-Warnings":"3"}}))
 const view=render(<GrantWarnings session={session} routes={routes as unknown as React.ComponentProps<typeof GrantWarnings>["routes"]} locale="zh-CN"/>)
 expect((await screen.findByText(/3 项授权/)).getAttribute("href")).toBe("#secrets/tenant")
 expect(sourceModuleRequest).toHaveBeenCalledTimes(1)
 view.unmount()
})
