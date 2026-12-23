// The play milestones the browser game announces: each one once, in order, at
// the step the built-in pilot's game first reaches it.
#include <cstdio>
#include <string>
#include <vector>

#include "check.h"
#include "sim/autopilot.h"
#include "sim/milestones.h"

using namespace belfry;

int main() {
    World w = newGame();
    Milestones milestones;
    CHECK(milestonesReached(w) == 0);
    std::vector<std::string> said;
    std::vector<World> at;
    const auto announce = [&](const char* id) {
        said.push_back(id);
        at.push_back(w);
        std::printf("%s on night %d at %.0f s\n", id, w.night + 1, static_cast<double>(seconds(w)));
    };
    for (int night = 0; night < kNights; ++night) {
        startNight(w, night);
        milestones.watch(milestonesReached(w), announce);
        for (int i = 0; i < 600 * kTickRate && w.phase == Phase::Flying; ++i) {
            step(w, autopilot(w));
            milestones.watch(milestonesReached(w), announce);
        }
    }
    // The pilot flies past the first night's strays, so it meets one only on the second; a player who
    // gathers one on the way home reaches it first, as listed.
    const std::vector<std::string> pilots = {"bat-home", "night-2", "stray-gathered", "night-4", "all-nights"};
    const std::vector<std::string> all(std::begin(kMilestoneIds), std::end(kMilestoneIds));
    CHECK(said == pilots);
    if (said != pilots) {
        TEST_MAIN_END();
    }
    // Each at its own moment, and not before.
    CHECK(at[0].night == 0 && at[0].home >= 1 && at[0].gathered == 0);
    CHECK(at[1].night == 1 && at[1].tick == 0);
    CHECK(at[2].night == 1 && at[2].gathered >= 1);  // two can join in one step
    CHECK(at[3].night == 3 && at[3].tick == 0);
    CHECK(at[4].phase == Phase::Finished);

    // A new game in the same sitting says nothing twice.
    milestones.watch(milestonesReached(newGame()), announce);
    milestones.watch(milestonesReached(w), announce);
    CHECK(said.size() == all.size());
    TEST_MAIN_END();
}
