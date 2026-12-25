"""Mocked local browser checks; no Supabase users or live AI provider used."""
import os
from frontend_audit import APP, Fixtures, context, login, sync_playwright, USER
JOB = "50000000-0000-4000-8000-000000000001"
OWNER = "50000000-0000-4000-8000-000000000003"
def main():
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
        fixture=Fixtures(["JOB_SEEKER"])
        fixture.tables["jobs"]=[{"id":JOB,"recruiter_id":OWNER,"title":"Fixture nearby technician","description":"Test job description","status":"PUBLISHED","work_mode":"ONSITE","employment_type":"FULL_TIME","city":"Hyderabad","country_code":"IN","vacancies":2,"filled_vacancies":0,"job_skills":[],"job_schedules":[],"resume_requirement":"OPTIONAL","created_at":"2026-01-01T00:00:00Z"}]
        ctx,page,errors=context(browser,fixture,1280)
        login(page)
        page.goto(APP+"/jobs")
        page.get_by_role("button",name="Nearby Jobs",exact=True).click()
        page.get_by_label("Latitude").fill("17.385")
        page.get_by_label("Longitude").fill("78.487")
        page.get_by_role("button",name="Find nearby jobs").click()
        page.get_by_text("12.4 km",exact=True).wait_for()
        assert "latitude" not in page.url and "longitude" not in page.url
        assert any(w[0]=="find_nearby_jobs" and w[2]["p_radius"]==100 for w in fixture.writes)
        print("PASS nearby panel 100 km search, distance and no coordinate URL",flush=True)
        page.screenshot(path="/tmp/ws13-nearby.png")
        page.get_by_role("button",name="Open WORKSPHERE AI Agent").click()
        page.get_by_role("textbox",name="Message WORKSPHERE AI Agent").fill("Find technician jobs")
        page.get_by_role("button",name="Send message").click()
        page.get_by_text("checked live listings",exact=False).wait_for()
        page.get_by_role("button",name="Fixture nearby technician",exact=True).wait_for()
        page.get_by_role("button",name="Minimize agent",exact=True).click()
        print("PASS floating AI agent queries listings and displays linked results",flush=True)
        page.get_by_role("link",name="Fixture nearby technician").first.click()
        page.wait_for_url("**/jobs/"+JOB)
        page.get_by_role("button",name="Talk to Contact Agent").click()
        for answer in ["Fixture experience","Available immediately","What is the pay?"]:
            page.get_by_label("Your answer").fill(answer)
            if answer=="What is the pay?":
                page.get_by_label("Job question",exact=True).fill("What are the hours?")
                page.get_by_role("button",name="Save question for recruiter").click()
                page.get_by_text("The recruiter can answer this question",exact=False).wait_for()
            page.get_by_role("button",name="Next",exact=True).click()
        page.get_by_role("heading",name="Review your conversation").wait_for()
        send=page.get_by_role("button",name="Send to recruiter")
        assert send.is_disabled()
        page.screenshot(path="/tmp/ws13-contact.png")
        page.get_by_label("I agree to send this transcript").check()
        send.click()
        page.get_by_text("Your conversation was saved",exact=False).wait_for()
        assert any(w[0]=="submit_recruitment_contact" for w in fixture.writes)
        assert not errors,errors
        print("PASS contact conversation review, consent and confirmed submit",flush=True)
        ctx.close()
        fixture=Fixtures(["RECRUITER"])
        fixture.tables["recruitment_contact_requests"]=[{"id":"50000000-0000-4000-8000-000000000002","job_id":JOB,"seeker_id":OWNER,"transcript":"Fixture consented conversation","created_at":"2026-01-01T00:00:00Z","jobs":{"title":"Fixture nearby technician"}}]
        ctx,page,errors=context(browser,fixture,1280)
        login(page)
        page.goto(APP+"/recruiter/jobs")
        page.get_by_text("Recruitment Contact Inbox",exact=True).wait_for()
        page.get_by_text("Fixture nearby technician",exact=False).first.click()
        page.get_by_text("Fixture consented conversation",exact=True).wait_for()
        page.screenshot(path="/tmp/ws13-inbox.png")
        assert page.get_by_role("link",name="Open WhatsApp Web").get_attribute("href")=="https://web.whatsapp.com/"
        assert not errors,errors
        print("PASS recruiter inbox transcript and manual WhatsApp handoff",flush=True)
        ctx.close()
        browser.close()
if __name__=="__main__": main()
