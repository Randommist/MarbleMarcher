mod campaign;
mod levels;

use std::cell::RefCell;

const TICK_RATE: f64 = 120.;
const DT: f32 = 1.0 / TICK_RATE as f32;
const RADIUS: f32 = 0.48;
const WIDTH: f32 = 1.56;
const DROP: f32 = 0.62;
const GOAL: f32 = 1.04;
// x,z at each end of a bridge. Adjacent spans overlap at rounded landings.
const TRACK: [[f32; 4]; 5] = [
    [0., 1.6, 0., -5.],
    [0., -5., 4., -9.],
    [4., -9., 4., -14.],
    [4., -14., -1., -19.],
    [-1., -19., -1., -25.],
];
// Position and half-size of the root of each recursive bumper.
const REEFS: [[f32; 4]; 4] = [
    [-1.98, 0.1, -5., 0.83],
    [5.98, -0.3, -10., 0.87],
    [5.98, -0.5, -14., 0.83],
    [-2.98, -0.83, -20., 0.87],
];

#[derive(Clone, Copy, Default)]
struct Vec3(f32, f32, f32);

impl Vec3 {
    fn dot(self, b: Self) -> f32 {
        self.0 * b.0 + self.1 * b.1 + self.2 * b.2
    }
    fn add(self, b: Self) -> Self {
        Self(self.0 + b.0, self.1 + b.1, self.2 + b.2)
    }
    fn scale(self, s: f32) -> Self {
        Self(self.0 * s, self.1 * s, self.2 * s)
    }
}

struct Game {
    pos: Vec3,
    vel: Vec3,
    spin: [f32; 4],
    grounded: bool,
    ticks: u32,
    finished: bool,
    pending_ticks: f64,
}

impl Game {
    fn new() -> Self {
        Self {
            pos: Vec3(0., RADIUS, 0.),
            vel: Vec3::default(),
            spin: [0., 0., 0., 1.],
            grounded: true,
            ticks: 0,
            finished: false,
            pending_ticks: 0.,
        }
    }

    fn contact(&mut self, separation: Vec3, bounce: f32) {
        let d2 = separation.dot(separation);
        if d2 >= RADIUS * RADIUS || d2 == 0. {
            return;
        }
        let distance = d2.sqrt();
        let normal = separation.scale(1. / distance);
        self.pos = self.pos.add(normal.scale(RADIUS - distance));
        let impact = self.vel.dot(normal);
        if impact < 0. {
            let restitution = if impact < -1.5 { bounce } else { 0. };
            self.vel = self.vel.add(normal.scale(-impact * (1. + restitution)));
        }
        self.grounded |= normal.1 > 0.65 && self.vel.1 < 0.2;
    }

    fn bridge(&mut self, [x, z, end_x, end_z]: [f32; 4], top: f32) {
        let dx = end_x - x;
        let dz = end_z - z;
        let t =
            (((self.pos.0 - x) * dx + (self.pos.2 - z) * dz) / (dx * dx + dz * dz)).clamp(0., 1.);
        let side = Vec3(self.pos.0 - x - dx * t, 0., self.pos.2 - z - dz * t);
        let d = side.dot(side).sqrt();
        let horizontal = if d > WIDTH {
            side.scale(1. - WIDTH / d)
        } else {
            Vec3::default()
        };
        let vertical = self.pos.1 - self.pos.1.clamp(top - 1.1, top);
        self.contact(horizontal.add(Vec3(0., vertical, 0.)), 0.18);
    }

    // Visit only subtrees whose bounding cube overlaps the ball.
    fn reef(&mut self, center: Vec3, half: f32, depth: u8) {
        let Vec3(x, y, z) = self.pos.add(center.scale(-1.));
        if x.abs().max(y.abs()).max(z.abs()) > half * 1.51 + RADIUS {
            return;
        }
        let outside = |v: f32| v - v.clamp(-half, half);
        self.contact(Vec3(outside(x), outside(y), outside(z)), 0.52);
        if depth == 0 {
            return;
        }
        for i in 0..8 {
            let offset = |bit| if i & bit == 0 { half } else { -half };
            let corner = Vec3(offset(1), offset(2), offset(4));
            self.reef(center.add(corner), half * 0.335, depth - 1);
        }
    }

    fn roll(&mut self) {
        // Integrate the world-space angular velocity (up × v) / radius.
        let [x, y, z, w] = self.spin;
        let a = self.vel.2 * DT / (2. * RADIUS);
        let b = -self.vel.0 * DT / (2. * RADIUS);
        let q = [
            x + a * w - b * y,
            y + b * x - a * z,
            z + b * w + a * y,
            w - a * x - b * z,
        ];
        let length = q.iter().map(|n| n * n).sum::<f32>().sqrt();
        self.spin = q.map(|v| v / length);
    }

    fn step(&mut self, x: f32, z: f32) -> bool {
        let mag = (x * x + z * z).sqrt();
        if self.finished || (self.ticks == 0 && mag < 0.01) {
            return false;
        }
        self.ticks += 1;
        let drag = if !self.grounded {
            0.08
        } else if mag < 0.01 {
            4.1
        } else {
            2.65
        };
        let drive = if self.grounded { 13.5 } else { 2.2 } / mag.max(1.);
        self.vel.0 += (x * drive - drag * self.vel.0) * DT;
        self.vel.2 += (z * drive - drag * self.vel.2) * DT;
        self.vel.1 -= 17. * DT;
        self.pos = self.pos.add(self.vel.scale(DT));
        self.grounded = false;
        for _ in 0..2 {
            for (i, span) in TRACK.iter().enumerate() {
                self.bridge(*span, -((i / 2) as f32) * DROP);
            }
            for [cx, cy, cz, half] in REEFS {
                self.reef(Vec3(cx, cy, cz), half, 3);
            }
        }
        if self.grounded {
            self.roll();
        }
        if self.pos.1 < -3.35 {
            *self = Self::new();
            return true;
        }
        let [_, _, fx, fz] = TRACK[4];
        self.finished = self.grounded && (self.pos.0 - fx).hypot(self.pos.2 - fz) < GOAL;
        false
    }
}

thread_local! {
    static GAME: RefCell<Game> = RefCell::new(Game::new());
    static OUTPUT: RefCell<[[f32; 4]; 13]> = RefCell::new([[0.; 4]; 13]);
}

#[no_mangle]
pub extern "C" fn reset() {
    GAME.with(|v| *v.borrow_mut() = Game::new());
}

// The first 12 vec4s are copied directly into the rendering uniform buffer.
#[no_mangle]
pub extern "C" fn advance(seconds: f64, x: f32, z: f32) -> *const f32 {
    GAME.with(|cell| {
        let mut game = cell.borrow_mut();
        let mut fell = false;
        // Allow for roundoff when several display frames add up to a whole tick.
        // Carry the tiny negative remainder so the tolerance never adds time.
        game.pending_ticks += seconds.clamp(0., 0.25) * TICK_RATE;
        while game.pending_ticks >= 1. - 1e-9 {
            game.pending_ticks -= 1.;
            if game.step(x, z) {
                fell = true;
                break;
            }
        }
        OUTPUT.with(|buf| {
            let mut out = buf.borrow_mut();
            let Vec3(px, py, pz) = game.pos;
            out[0] = [px, py, pz, RADIUS];
            out[1] = [WIDTH, DROP, GOAL, 1.];
            out[2] = game.spin;
            out[3..8].copy_from_slice(&TRACK);
            out[8..12].copy_from_slice(&REEFS);
            out[12] = [
                game.ticks as f32 / TICK_RATE as f32,
                game.finished as u8 as f32,
                fell as u8 as f32,
                game.vel.0.hypot(game.vel.2),
            ];
            out.as_ptr().cast()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_and_drag() {
        let mut g = Game::new();
        for _ in 0..120 {
            g.step(0., 0.);
        }
        assert_eq!(g.ticks, 0);
        for _ in 0..60 {
            g.step(0., -1.);
        }
        assert!(g.vel.2 < -3.);
        for _ in 0..200 {
            g.step(0., 0.);
        }
        assert!(g.vel.2.abs() < 0.01 && g.grounded);
        assert!((g.pos.1 - RADIUS).abs() < 0.0001);
    }

    #[test]
    fn fall_resets_run() {
        let mut g = Game::new();
        assert!((0..240).any(|_| g.step(1., 0.)));
        assert_eq!(g.ticks, 0);
        assert_eq!(g.pos.0, 0.);
    }

    #[test]
    fn hits_child_cube_outside_parent() {
        let mut g = Game::new();
        g.pos = Vec3(1.7, 1., 1.);
        g.vel = Vec3(-4., 0., 0.);
        g.reef(Vec3::default(), 1., 3);
        assert!(g.vel.0 > 0. && g.pos.0 > 1.7);
    }

    #[test]
    fn route_can_be_finished_and_time_freezes() {
        let mut g = Game::new();
        let mut airborne = 0;
        for [_, _, x, z] in TRACK {
            for _ in 0..400 {
                let dx = x - g.pos.0 - 0.27 * g.vel.0;
                let dz = z - g.pos.2 - 0.27 * g.vel.2;
                assert!(!g.step(dx, dz));
                if !g.grounded {
                    airborne += 1;
                }
                if (g.pos.0 - x).hypot(g.pos.2 - z) < 0.55 || g.finished {
                    break;
                }
            }
        }
        assert!(airborne > 10 && g.finished);
        let ticks = g.ticks;
        g.step(1., 0.);
        assert_eq!(g.ticks, ticks);
    }
}
