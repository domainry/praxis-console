package workflow

import "testing"

func TestReviewRequiresAssignedOpenTask(t *testing.T) {
	r := Run{State: "pending", Applicant: "u", OpenTasks: []Task{{User: "u"}, {User: "m"}}}
	if r.CanReview(Actor{ID: "u"}) || !r.CanReview(Actor{ID: "m"}) || r.CanReview(Actor{ID: "other"}) {
		t.Fatal("task visibility")
	}
}
func TestPublishRequiresGraph(t *testing.T) {
	if (Definition{Name: "流程", Steps: []Step{{Name: "review"}}}).Validate(true) == nil {
		t.Fatal("projected steps cannot authorize a publication")
	}
}
