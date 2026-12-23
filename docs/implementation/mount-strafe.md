# Strafing on mounts and body turn (6.32)

The owner's remark of 03.11: strafing on a horse works wrong. Before this the mount did not turn at all: the horse ran sideways while looking forward.

## What was recorded from Wow.exe

The `F:\WowOracle` test stand, mode `--ground 1`. Models: horse 2404, ram 2736, raptor 4806, mammoth 25450, skeletal gryphon on the ground 26303. All five behave the same way.

| Keys | Turn of the whole mount | The animal's clip |
|---|---|---|
| forward or nothing | 0 | Run or Stand |
| forward + strafe | ±45° toward the strafe | Run |
| strafe | ±90° | Run |
| backward + strafe | ∓45°, mirrored | Walkbackwards |

The table is the same as for a character on foot (`strafeYawTarget`). The rider sits along the mount, and the upper body (SpineLow and the head) turns back toward the view direction.

An exception found in the disassembly: mounts with model flag 0x200 or 0x1000. One CreatureModelData row out of 1467 has such a flag, and it is not a mount, so the exception is not modeled.

## How the body reaches the angle

Disassembly of 0x0073dab0 and 0x00719660; the constants were read from the executable.

- **Strafe pressed:** a SmoothCD spring toward the target angle, rate 20 per second (`_DAT_009f281c`).
- **No strafe, but forward, backward or falling** (`flags & 0x1003`): the same spring back to the view direction.
- **Death, water, flight:** the body is on the view direction at once, with no unwinding.
- **Standing still:** no spring; the body stays turned and levels out. The law of the return was recorded from the bones on 03.11 and is described in [anim-blends](anim-blends.md): the estimate below, "about 4 s", was made by eye at 29 frames per second and no longer applies.

A series of frames of the horse after the key is released, standing. The angles were estimated by eye from the frames:

| Time after release, ms | 150 | 450 | 750 | 1050–1950 | 2250–2850 | 3150 | 3450 | 3750 | 4050 |
|---|---|---|---|---|---|---|---|---|---|
| Angle, ° | 90 | 85 | 55 | 50 | 40 | 30 | 15 | 8 | 0 |

On foot the picture is similar (frames `sf-stop-*`). WebClient used to return the body in 150 ms at a constant rate.

## How it is done

- `AnimatedModel.ts`: `strafeYawTarget` no longer zeroes the angle in the saddle. `stepStrafeYaw` implements the three modes above, `strafeYawSnapsBack` is responsible for the reset.
- `WorldRenderer3D.ts`: `#applyStrafeYaw` turns the mount's node; a rider in the saddle keeps the pelvis in place, and only the shares of the spine and head are turned back (`applyStrafeYaw`, `seated`).
- The rate of leveling out while standing is `STRAFE_YAW_SETTLE_RATE`, 25° per second, fitted to this series. The real Wow.exe rule for this branch has not been worked out.

## What is not done and not checked

- The rule for leveling out while standing (`param_1[0x20d]`, `param_1[0x2af]`, set in 0x00735f60 when the direction changes) has not been worked out. The series shows a kink at about 750 ms, while our rate is constant.
- Here the angle is counted from the view direction; in Wow.exe it is a separate absolute angle. Turning with the mouse right after a strafe while standing may differ.
- On the test stand horse 2404 is dark, armored and with armored hooves, while in WebClient it is a bay with a light saddle. The draws differ too: 1430/504/490/1392 primitives on the test stand and 1504/512/490/1182 in the parsed `00.skin`. The cause has not been established. The guess that WarcraftXL is responsible was not checked.
- Blend times were not compared numerically: the test stand currently writes only constants c0–c31, and the bone palette lies higher.
