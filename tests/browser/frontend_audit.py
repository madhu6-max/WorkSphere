"""Local Chromium smoke tests with synthetic HTTP-only Supabase/Express fixtures.
No real credentials, remote requests, or persistence outside this browser session.
Requires pip install playwright and Chromium (CHROMIUM_PATH can override).
Build with VITE_SUPABASE_URL=http://127.0.0.1:54321,
VITE_SUPABASE_PUBLISHABLE_KEY=local-test-only-not-real,
VITE_API_URL=http://127.0.0.1:54322 and run vite preview on port 4173.
"""
import base64
import json
import os
import time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

APP = "http://127.0.0.1:4173"
USER = "10000000-0000-4000-8000-000000000001"
SKILL = "20000000-0000-4000-8000-000000000001"
INTEREST = "30000000-0000-4000-8000-000000000001"
NOW = "2026-01-01T00:00:00Z"

def token():
    def enc(obj):
        return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")
    return enc({"alg":"HS256","typ":"JWT"}) + "." + enc({
        "sub":USER,"role":"authenticated","aud":"authenticated","exp":int(time.time())+3600,
        "iat":int(time.time()),"session_id":"40000000-0000-4000-8000-000000000001"
    }) + ".fixture"

class Fixtures:
    def __init__(self, roles, completed=True):
        self.roles = list(roles)
        self.profile = {"id":USER,"full_name":"Fixture Person","phone":"+15555550100",
                        "country_code":"IN","preferred_language":"en","avatar_url":None,
                        "onboarding_completed_at":NOW if completed else None,"created_at":NOW,"updated_at":NOW}
        self.user = {"id":USER,"email":"fixture@example.invalid","aud":"authenticated","role":"authenticated",
                     "email_confirmed_at":NOW,"app_metadata":{"provider":"email","providers":["email"]},
                     "user_metadata":{"full_name":"Fixture Person"},"created_at":NOW,"updated_at":NOW}
        self.fail_table = None
        self.writes = []
        self.tables = {
            "worker_profiles":[{"user_id":USER,"bio":"Fixture bio","preferred_city":"Hyderabad",
                "preferred_country":"IN","experience_years":2,"preferred_job_types":["FULL_TIME"],
                "availability_status":"AVAILABLE","willing_to_relocate":False,"profile_visibility":True}] if "JOB_SEEKER" in roles else [],
            "recruiter_profiles":[{"user_id":USER,"recruiter_type":"INDIVIDUAL","verification_status":"UNVERIFIED"}] if "RECRUITER" in roles else [],
            "skills":[{"id":SKILL,"name":"Fixture Skill","category":"General"}],
            "interests":[{"id":INTEREST,"name":"Fixture Interest","category":"General"}],
            "countries":[{"country_code":"IN","country_name":"India","is_active":True}],
            "languages":[{"language_tag":"en","language_name":"English","native_name":"English","is_active":True}],
            "currencies":[{"currency_code":"INR","currency_name":"Indian Rupee","symbol":"₹","is_active":True}]
        }
    def handler(self, route):
        req = route.request
        parts = urlsplit(req.url)
        if parts.netloc == "127.0.0.1:4173":
            route.continue_()
            return
        if parts.netloc not in ("127.0.0.1:54321","127.0.0.1:54322"):
            route.abort()
            return
        headers = {"access-control-allow-origin":"*","access-control-allow-headers":"*",
                   "access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS,PUT"}
        def out(data, status=200):
            route.fulfill(status=status,headers=headers,content_type="application/json",body=json.dumps(data))
        if req.method == "OPTIONS":
            out({})
            return
        path = parts.path
        if path.startswith("/auth/v1/token"):
            out({"access_token":token(),"token_type":"bearer","expires_in":3600,
                 "expires_at":int(time.time())+3600,"refresh_token":"fixture-refresh-token","user":self.user})
        elif path == "/auth/v1/user":
            out(self.user)
        elif path.startswith("/auth/v1/"):
            out({})
        elif path.startswith("/rest/v1/rpc/"):
            name = path.split("/")[-1]
            body = req.post_data_json if req.post_data else {}
            if name == "save_my_onboarding":
                if self.fail_table == "user_skills":
                    out({"message":"Fixture database rejected save","code":"42501"},403)
                    return
                data = body["p_data"]
                assert not any(key in data for key in ("userId","user_id"))
                assert data["selectedSkills"] and data["selectedInterestIds"]
                self.writes.append((name,req.method,body))
                self.profile.update(full_name=data["fullName"],phone=data["phone"],
                    country_code=data["preferredCountry"],preferred_language=data["preferredLanguage"],onboarding_completed_at=NOW)
                if data.get("enableWorker") and "JOB_SEEKER" not in self.roles:
                    self.roles.append("JOB_SEEKER")
                out(NOW)
            elif name == "activate_my_workspace":
                if self.fail_table == "user_roles":
                    out({"message":"Fixture database rejected save","code":"42501"},403)
                    return
                role=body["p_role"]
                assert role in ("JOB_SEEKER","RECRUITER")
                self.writes.append((name,req.method,body))
                if role not in self.roles:
                    self.roles.append(role)
                if role == "RECRUITER" and not self.tables["recruiter_profiles"]:
                    self.tables["recruiter_profiles"]=[{"user_id":USER,"recruiter_type":"INDIVIDUAL","verification_status":"UNVERIFIED"}]
                out(None)
            elif name == "find_nearby_jobs":
                assert 1 <= body["p_radius"] <= 100
                self.writes.append((name,req.method,body))
                out({"total":1,"jobs":[{"id":"50000000-0000-4000-8000-000000000001","title":"Fixture nearby technician","city":"Hyderabad","country_code":"IN","employment_type":"FULL_TIME","distance_km":12.4,"open_vacancies":2}]})
            elif name == "submit_recruitment_contact":
                assert body["p_consent"] is True and "Fixture experience" in body["p_transcript"]
                self.writes.append((name,req.method,body))
                out("50000000-0000-4000-8000-000000000002")
            else:
                out([])
        elif path.startswith("/rest/v1/"):
            table = path.split("/")[-1]
            if req.method != "GET":
                if table == self.fail_table:
                    out({"message":"Fixture database rejected save","code":"42501"},403)
                    return
                body = req.post_data_json if req.post_data else {}
                self.writes.append((table,req.method,body))
                rows = body if isinstance(body,list) else [body]
                if table == "user_roles":
                    for row in rows:
                        assert row["role"] in ("JOB_SEEKER","RECRUITER")
                        if row["role"] not in self.roles:
                            self.roles.append(row["role"])
                elif table == "profiles":
                    self.profile.update(body)
                elif table in ("worker_profiles","recruiter_profiles"):
                    if not self.tables[table]:
                        self.tables[table] = rows
                    elif "ignore-duplicates" not in req.headers.get("prefer",""):
                        self.tables[table][0].update(body)
                else:
                    self.tables[table] = rows
                if "return=representation" in req.headers.get("prefer",""):
                    out(rows)
                else: out({},201)
                return
            rows = [self.profile] if table == "profiles" else [{"role":r} for r in self.roles] if table == "user_roles" else self.tables.get(table,[])
            if "application/vnd.pgrst.object+json" in req.headers.get("accept",""):
                out(rows[0] if rows else None)
            else: out(rows)
        elif path == "/api/health":
            out({"status":"ok","success":True})
        else:
            out({"message":"Fixture endpoint unavailable","code":"FIXTURE_UNAVAILABLE","success":False},503)

def login(page):
    page.goto(APP+"/login")
    page.locator('input[name=email]').fill("fixture@example.invalid")
    page.locator('input[name=password]').fill("fixture-password-123")
    page.locator("form button[type=submit]").click()
    page.wait_for_url(lambda url: "/login" not in url, timeout=15000)

def audit_page(page,path,expected=None):
    page.goto(APP+path,wait_until="domcontentloaded")
    try:
        page.wait_for_function("document.querySelector('h1') && document.body.innerText.trim().length > 40",timeout=15000)
    except Exception:
        print("Route did not render:",path,page.url,page.locator("body").inner_text()[:350],flush=True)
        raise
    page.wait_for_timeout(250)
    assert urlsplit(page.url).path == (expected or path),(path,page.url)
    assert page.locator("h1").first.is_visible(),path
    width = page.evaluate("({scroll:document.documentElement.scrollWidth,viewport:innerWidth})")
    assert width["scroll"] <= width["viewport"]+2,(path,width)
    print("PASS route",path,"->",urlsplit(page.url).path, "viewport",width["viewport"], "heading",page.locator("h1").first.inner_text(),flush=True)

def context(browser,fixtures,width):
    ctx=browser.new_context(viewport={"width":width,"height":900})
    ctx.route("**/*",fixtures.handler)
    ctx.route_web_socket("**/*",lambda ws: None)
    page=ctx.new_page()
    page.set_default_timeout(10000)
    errors=[]
    page.on("pageerror",lambda err: errors.append(str(err)))
    return ctx,page,errors

def onboarding(page,fixtures):
    assert page.url.endswith("/onboarding")
    page.locator("input[name=dateOfBirth]").fill("1995-01-01")
    page.get_by_role("button",name="Continue",exact=True).click()
    page.get_by_placeholder("e.g., Telangana, California").fill("Telangana")
    page.get_by_placeholder("e.g., Hyderabad, Austin").fill("Hyderabad")
    page.get_by_role("button",name="Continue",exact=True).click()
    page.get_by_role("button",name="Continue",exact=True).click()
    page.get_by_role("button",name="+ Fixture Skill",exact=True).click()
    page.get_by_role("button",name="Fixture Interest",exact=True).click()
    page.get_by_role("button",name="Continue",exact=True).click()
    page.get_by_role("button",name="Review Profile").click()
    page.get_by_role("button",name="Complete Profile").wait_for()
    assert not fixtures.writes, fixtures.writes
    print("PASS review step does not submit prematurely",flush=True)
    fixtures.fail_table="user_skills"
    page.get_by_role("button",name="Complete Profile").click()
    page.get_by_text("Fixture database rejected save",exact=True).wait_for()
    assert page.get_by_role("heading",name="Profile Completed").count()==0
    print("PASS onboarding rejects failed DB write without false success",flush=True)
    fixtures.fail_table=None
    page.get_by_role("button",name="Complete Profile").click()
    page.get_by_role("heading",name="Profile Completed").wait_for()
    assert fixtures.profile["onboarding_completed_at"]
    assert fixtures.profile["full_name"]=="Fixture Person"
    print("PASS onboarding completion after confirmed DB save",flush=True)
    page.get_by_role("button",name="Choose Your Workspace").click()
    page.wait_for_url("**/workspace")
    fixtures.fail_table="user_roles"
    page.get_by_role("button",name="Open Recruiter Dashboard").click()
    page.get_by_text("Fixture database rejected save",exact=True).wait_for()
    assert page.url.endswith("/workspace") and "RECRUITER" not in fixtures.roles
    print("PASS workspace role failure remains visible, no navigation",flush=True)
    fixtures.fail_table=None
    page.get_by_role("button",name="Open Recruiter Dashboard").click()
    page.wait_for_url("**/recruiter/dashboard")
    assert "RECRUITER" in fixtures.roles
    audit_page(page,"/login","/recruiter/dashboard")
    print("PASS workspace role creation and preference after reload",flush=True)

def main():
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
        for width in (390,1280):
            ctx,page,errors=context(browser,Fixtures([]),width)
            for path in ("/","/login","/register","/forgot-password","/help"):
                audit_page(page,path)
            audit_page(page,"/dashboard","/login")
            audit_page(page,"/admin","/login")
            assert not errors,errors
            ctx.close()
        for roles,paths in [
            (["JOB_SEEKER"],["/dashboard","/profile","/jobs","/applications","/saved-jobs","/compare","/messages","/notifications","/settings","/analytics","/workspace"]),
            (["RECRUITER"],["/recruiter/dashboard","/recruiter/profile","/recruiter/jobs","/recruiter/jobs/create","/recruiter/applications","/recruiter/verification","/messages","/notifications","/settings"]),
            (["ADMIN"],["/admin"])
        ]:
            for width in (390,1280):
                fixtures=Fixtures(roles)
                ctx,page,errors=context(browser,fixtures,width)
                login(page)
                for path in paths: audit_page(page,path)
                if roles==["JOB_SEEKER"]:
                    audit_page(page,"/admin","/dashboard")
                    page.goto(APP+"/settings")
                    page.get_by_role("button",name="Workspaces & Local State",exact=False).click()
                    page.get_by_role("button",name="Enable Recruiter Role").click()
                    page.locator("#settings-workspaces-panel").get_by_text("RECRUITER",exact=True).wait_for()
                    assert "RECRUITER" in fixtures.roles
                    print("PASS settings role enabling",width,flush=True)
                assert not errors,errors
                ctx.close()
        fixtures=Fixtures(["JOB_SEEKER"],completed=False)
        ctx,page,errors=context(browser,fixtures,390)
        login(page)
        audit_page(page,"/onboarding")
        assert not errors,errors
        ctx.close()
        fixtures=Fixtures(["JOB_SEEKER"],completed=False)
        ctx,page,errors=context(browser,fixtures,1280)
        login(page)
        onboarding(page,fixtures)
        assert not errors,errors
        ctx.close()
        browser.close()
        print("ALL BROWSER CHECKS PASSED",flush=True)
if __name__=="__main__": main()
