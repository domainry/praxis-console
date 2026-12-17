import {afterEach,expect,it,vi} from "vitest"
import {authClient,type IdentitySession} from "../auth-client"
import {ssoTestCallback,testSSO} from "./ssoTest"
afterEach(()=>{vi.restoreAllMocks();history.replaceState(null,"","/");sessionStorage.clear()})
it("leaves ordinary login codes untouched",()=>{
 history.replaceState(null,"","/auth/callback?code=ordinary")
 expect(ssoTestCallback()).toBe(false)
 expect(location.search).toContain("ordinary")
})
for(const valid of [false,true])it("checks callback state and isolates session "+valid,async()=>{
 vi.spyOn(authClient,"discoverEnterpriseProviders").mockResolvedValue([{key:"corporate",type:"oidc",enabled:true,label:"Example"}])
 vi.spyOn(authClient,"startProvider").mockResolvedValue({provider:"corporate",state:"expected",auth_url:"https://example.com/login"})
 vi.spyOn(window,"close").mockImplementation(()=>{})
 vi.spyOn(window,"open").mockReturnValue({close:vi.fn(),sessionStorage,location:{replace:()=>{
 history.replaceState(null,"","/auth/callback?code=test&state="+(valid?"expected":"wrong"))
 expect(ssoTestCallback()).toBe(true)
 expect(location.search).toBe("")
 }}} as unknown as Window)
 const fetcher=vi.spyOn(globalThis,"fetch").mockResolvedValue(Response.json({user_id:"mapped",email:"a@example.com",role:"user",access_token:"discard"}))
 const result=testSSO({access_token:"admin"} as IdentitySession,"corporate","example.com",new AbortController().signal)
 if(!valid){await expect(result).rejects.toThrow("callback");expect(fetcher).not.toHaveBeenCalled();return}
 expect(await result).toEqual({userId:"mapped",email:"a@example.com",role:"user"})
 expect(fetcher.mock.calls[0][1]).toMatchObject({credentials:"omit",headers:{Authorization:"Bearer admin","X-Praxis-Login-Test":"1"}})
})

it("stops waiting when the provider popup closes without a callback",async()=>{
  vi.useFakeTimers()
  try {
    vi.spyOn(authClient,"discoverEnterpriseProviders").mockResolvedValue([{key:"corporate",type:"saml",enabled:true,label:"Example"}])
    vi.spyOn(authClient,"startProvider").mockResolvedValue({provider:"corporate",state:"expected",auth_url:"https://example.com/login"})
    const popup={closed:false,close:vi.fn(),sessionStorage,location:{replace:vi.fn()}}
    vi.spyOn(window,"open").mockReturnValue(popup as unknown as Window)
    const fetcher=vi.spyOn(globalThis,"fetch")
    const pending=testSSO({access_token:"admin"} as IdentitySession,"corporate","example.com",new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    expect(popup.location.replace).toHaveBeenCalledOnce()
    popup.closed=true
    const check=expect(pending).rejects.toThrow("cancelled")
    await vi.advanceTimersByTimeAsync(2000)
    await check
    expect(fetcher).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
