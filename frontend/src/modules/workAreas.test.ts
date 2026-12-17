import { describe, expect, it } from "vitest"
import { Users } from "lucide-react"
import { landingPage, sourcePage, workAreas } from "./workAreas"

describe("work areas", () => {
  it("only reorganizes authorized routes and preserves search names and unknown pages", () => {
    const keys = ["members", "usage/me", "models/routes", "models/routes", "future", "guard/reviews", "monitoring/alerts"]
    const items = keys.map(key => ({ key, label: key, icon: Users, sourceOwner: "praxis-identity" as const }))
    const groups = workAreas([{ key: "identity", label: "source", items }], "zh-CN")
    expect(groups.map(group => group.label)).toEqual(["我的工作", "企业管理", "模型管理", "AI 安全", "故障排查", "其他功能"])
    expect(groups.flatMap(group => group.items.map(item => item.key)).sort()).toEqual([...new Set(keys)].sort())
    expect(groups[2].items[0].aliases).toContain("models/routes")
    expect(items[2].label).toBe("models/routes")
    expect(workAreas([], "en-US")).toEqual([])
  })

  it("keeps personal settings available and omits empty sections for limited permissions", () => {
    const items = ["overview", "identity/trusted-devices", "monitoring/pipeline", "models/pricing"].map(key => ({
      key, label: key, icon: Users, sourceOwner: "test",
    }))
    const groups = workAreas([{ key: "overview", label: "source", items }], "zh-CN")
    expect(groups.map(group => [group.key, group.section])).toEqual([
      ["models", undefined], ["resources", "平台运维"], ["account", undefined],
    ])
    expect(groups.at(-1)?.items.map(item => item.key)).toEqual(["identity/trusted-devices"])
  })
})

it("selects an authorized landing page and gives admin duties priority over development", () => {
  const pages=["code/environments","members","guard/reviews","monitoring/overview"].map(key=>({key,label:key,icon:Users,sourceOwner:"test"}))
  expect(landingPage(pages,"praxis_developer",["praxis_tenant_administrator"],"")).toBe("members")
  expect(landingPage(pages,"administrator",[],"code/environments")).toBe("code/environments")
  expect(landingPage(pages,"security_administrator",[],"missing")).toBe("guard/reviews")
  expect(landingPage(pages,"platform_operator",[],"")).toBe("monitoring/overview")
  expect(landingPage(pages.slice(0,1),"administrator",[],"members")).toBe("code/environments")
  expect(landingPage([],"administrator",[],"members")).toBe("")
})

it("splits engineering views only for authorized source pages and groups authorized security configuration", () => {
  const keys=["code/environments","code/resources","code/repositories","secrets/tenant","service-accounts","identity/workload-keys","guard/reviews","guard/detectors","guard/policies","code/tool-policy","plugins"]
  const groups=workAreas([{key:"development",label:"",items:keys.map(key=>({key,label:key,icon:Users,sourceOwner:"test"}))}],"zh-CN",true)
  expect(groups.map(g=>g.items.map(i=>i.key))).toEqual([
    ["code/environments"],
    ["code/repositories","code/resources","service-accounts","secrets/tenant"],
    ["guard/policies","guard/reviews","code/tool-policy","plugins"],
  ])
  expect(groups[2].items.slice(0,3).map(i=>i.label)).toEqual(["安全策略","风险事件","工具权限"])
  expect(groups[1].items[3].label).toBe("密钥管理")
  expect(groups[1].items[3].aliases).toContain("服务签名密钥")
  expect(groups[1].items[1].aliases).toContain("镜像模板")
  expect(sourcePage("engineering/templates")).toBe("code/environments")
})

it("keeps the three employee destinations without leaking nested tools into other menus",()=>{
 const items=["identity/resource-delegations","plugins/mine","models/catalog","usage/me","secrets/mine","work/requests","code/environments","guard/reviews","plugins"].map(key=>({key,label:key,icon:Users,sourceOwner:"test"}))
 expect(workAreas([{key:"development",label:"",items}],"zh-CN").map(group=>[group.label,...group.items.map(item=>item.key)])).toEqual([
 ["我的工作","code/environments","work/requests","usage/me"],["AI 安全","guard/reviews","plugins"]
 ])
})

it("keeps template access independent of runtime access", () => {
  const groups = [{key:"development" as const,label:"",items:[{key:"code/environments",label:"环境",icon:Users,sourceOwner:"praxis-control"}]}]
  expect(workAreas(groups,"zh-CN",true)[1].items[0]).toMatchObject({key:"engineering/templates",label:"开发机管理"})
  expect(workAreas(groups,"zh-CN",false)).toHaveLength(1)
})

it.each(["identity/workload-keys", "secrets/tenant"])("keeps only the authorized key destination %s", key => {
  const groups = workAreas([{key:"identity",label:"",items:[{key, label:key, icon:Users, sourceOwner:"test"}]}], "zh-CN")
  expect(groups[0].items).toMatchObject([{key, label:"密钥管理"}])
})

it("groups model pages after capability filtering",()=>{
 const menus=(keys:string[])=>workAreas([{key:"models",label:"",items:keys.map(key=>({key,label:key,icon:Users,sourceOwner:"test"}))}],"zh-CN")[0].items
 expect(menus(["models/connections","models/routes","models/pricing","usage/tenant","usage/policies"]).map(i=>i.label)).toEqual(["模型供应商","模型中心","用量与预算"])
 expect(menus(["models/pricing","usage/policies"]).map(i=>i.key)).toEqual(["models/pricing","usage/policies"])
})
