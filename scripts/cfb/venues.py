#!/usr/bin/env python3
"""What CollegeFootballData's venue list doesn't carry.

BEARING  compass direction of each field's long axis, 0-179 degrees. Measured
         from the football pitch as drawn in OpenStreetMap (read Dec 23, 2026;
         (c) OpenStreetMap contributors, ODbL). Keyed by CFBD venue id. A venue
         that isn't here is shown by compass direction only -- never guessed.
         Left out on purpose: baseball parks that host a bowl (Yankee Stadium
         4102, Fenway Park 4245), whose football layout isn't mapped, and
         Protective Stadium (7221) and Yulman Stadium (4729), not mapped yet.
NAME     stadiums renamed since CFBD's list was last updated.
PLACE    venues CFBD lists without a location, or not at all. A game at one used
         to be dropped from the page without a word (four bowls in December 2026).
"""

BEARING = {
    347: 0, 477: 90, 499: 135, 587: 180, 721: 0, 1056: 173, 1964: 92, 2031: 89, 3493: 129,
    3558: 179, 3601: 168, 3604: 1, 3608: 92, 3615: 178, 3616: 142, 3619: 180, 3625: 1, 3626: 105,
    3628: 140, 3630: 140, 3632: 135, 3634: 0, 3636: 180, 3644: 171, 3646: 89, 3647: 178, 3651: 166,
    3652: 0, 3653: 1, 3654: 0, 3657: 3, 3660: 0, 3662: 95, 3665: 126, 3666: 142, 3670: 142, 3674: 0,
    3683: 121, 3687: 70, 3689: 177, 3693: 13, 3695: 174, 3696: 178, 3697: 135, 3699: 121, 3700: 1,
    3712: 16, 3713: 1, 3715: 166, 3725: 4, 3726: 0, 3727: 57, 3735: 1, 3738: 162, 3739: 2, 3752: 155,
    3757: 167, 3764: 180, 3765: 108, 3766: 0, 3768: 1, 3772: 179, 3775: 167, 3776: 149, 3784: 0,
    3785: 32, 3786: 180, 3787: 115, 3792: 168, 3793: 0, 3795: 141, 3796: 133, 3798: 180, 3799: 178,
    3801: 179, 3805: 144, 3806: 171, 3810: 155, 3812: 27, 3815: 180, 3816: 141, 3817: 14, 3820: 90,
    3825: 1, 3830: 0, 3831: 138, 3832: 179, 3833: 180, 3834: 0, 3835: 0, 3836: 76, 3838: 22,
    3839: 166, 3841: 1, 3842: 152, 3852: 141, 3853: 143, 3854: 31, 3855: 179, 3861: 7, 3873: 9,
    3876: 8, 3878: 1, 3886: 0, 3887: 1, 3891: 179, 3892: 120, 3893: 137, 3895: 180, 3905: 0,
    3907: 165, 3910: 5, 3912: 0, 3917: 115, 3918: 163, 3919: 180, 3923: 138, 3935: 149, 3936: 0,
    3940: 138, 3946: 164, 3947: 14, 3948: 121, 3953: 90, 3958: 157, 3965: 180, 3970: 149, 3971: 0,
    3973: 9, 3974: 33, 3975: 179, 3980: 47, 3982: 166, 3984: 5, 3985: 4, 3992: 174, 3994: 150,
    3996: 166, 4013: 179, 4246: 174, 4418: 130, 4727: 174, 4728: 109, 4899: 180, 5348: 77, 5388: 0,
    5960: 1, 6501: 26, 6526: 180, 6577: 28, 7173: 169, 7220: 138, 7311: 7,
}
BEARING = {k: v % 180 for k, v in BEARING.items()}

NAME = {
    3619: "Casino Del Sol Stadium",      # Arizona Stadium until Nov 2025
    3652: "Acrisure Bounce House",       # FBC Mortgage Stadium until 2025
    3784: "Galaxy Stadium",              # Jones AT&T Stadium until 2026
}

PLACE = {
    4882: dict(name="Hiram Bithorn Stadium", city="San Juan", state="PR", latitude=18.4158, longitude=-66.0737,
               timezone="America/Puerto_Rico", dome=False),
    5455: dict(name="Ford Center at The Star", city="Frisco", state="TX", latitude=33.1106, longitude=-96.8284,
               timezone="America/Chicago", dome=True),
    11946: dict(name="Juan Ramón Loubriel Stadium", city="Bayamón", state="PR", latitude=18.3934, longitude=-66.1509,
                timezone="America/Puerto_Rico", dome=False),
}

P4 = {"SEC", "Big Ten", "Big 12", "ACC"}


def power(*teams):
    """True when any (school, conference) pair is a Power 4 side (Notre Dame counts)."""
    return any(conf in P4 or school == "Notre Dame" for school, conf in teams)
