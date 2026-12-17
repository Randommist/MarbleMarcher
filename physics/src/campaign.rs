// Marble Marcher campaign. Ported from Level.cpp and Scene.cpp in Marble Marcher.
// Copyright (C) 2018 CodeParade. GPL-2.0-or-later, see public/marble/COPYING.txt.
use super::{RefCell, Vec3};

use super::levels::{Level, LEVELS};

impl Vec3 {
    fn cross(self, b: Self) -> Self {
        Self(
            self.1 * b.2 - self.2 * b.1,
            self.2 * b.0 - self.0 * b.2,
            self.0 * b.1 - self.1 * b.0,
        )
    }
    fn unit(self) -> Self {
        self.scale(1. / self.dot(self).sqrt().max(1e-12))
    }
    fn with_w(self, w: f32) -> [f32; 4] {
        [self.0, self.1, self.2, w]
    }
}

const ITERS: usize = 16;
const SUBSTEPS: usize = 6;

struct Fractal {
    level: &'static Level,
    rotation: [f32; 4],
    shift: Vec3,
    scale: f32,
    ceiling: f32,
}

impl Fractal {
    fn new(level: &'static Level) -> Self {
        let scale = level.scale.powi(ITERS as i32);
        // Folds preserve length, followed by scaling and translation.
        // Pull the final bounding sphere back through all 16 iterations.
        let mut bound = 6. * 3_f32.sqrt();
        let max_shift = level.shift.dot(level.shift).sqrt() + level.animation[2].abs();
        for _ in 0..ITERS {
            bound = (bound + max_shift) / level.scale;
        }
        let mut world = Self {
            level,
            rotation: [0.; 4],
            shift: level.shift,
            scale,
            ceiling: bound.max(level.flag.1 + 5. * level.radius) + 0.01,
        };
        world.animate(0);
        world
    }

    fn animate(&mut self, frame: u32) {
        let [a, b, c] = self.level.animation;
        let t = frame as f32;
        let (sz, cz) = (self.level.angles[0] + a * (t * 0.015).sin()).sin_cos();
        let (sx, cx) = (self.level.angles[1] + b * (t * 0.015).sin()).sin_cos();
        self.rotation = [sz, cz, sx, cx];
        self.shift.1 = self.level.shift.1 + c * (t * 0.015).sin();
    }

    // DE and NP share the same forward pass. Retain the signs and the order
    // before sorting so a contact can be mapped back to world coordinates.
    fn sample(&self, pos: Vec3) -> (f32, Option<Vec3>) {
        let [sz, cz, sx, cx] = self.rotation;
        let mut history = [(Vec3::default(), Vec3::default()); ITERS];
        let mut p = pos;
        for entry in &mut history {
            let Vec3(x, y, z) = Vec3(p.0.abs(), p.1.abs(), p.2.abs());
            let mut x1 = cz * x + sz * y;
            let mut y1 = cz * y - sz * x;
            let mut z1 = z;
            *entry = (p, Vec3(x1, y1, z1));
            let a = (x1 - y1).min(0.);
            x1 -= a;
            y1 += a;
            let a = (x1 - z1).min(0.);
            x1 -= a;
            z1 += a;
            let a = (y1 - z1).min(0.);
            y1 -= a;
            z1 += a;
            p = Vec3(x1, cx * y1 + sx * z1, cx * z1 - sx * y1)
                .scale(self.level.scale)
                .add(self.shift);
        }
        let edge = |x: f32| x.abs() - 6.;
        let (a, b, c) = (edge(p.0), edge(p.1), edge(p.2));
        let v = Vec3(a.max(0.), b.max(0.), c.max(0.));
        let dist = (a.max(b).max(c).min(0.) + v.dot(v).sqrt()) / self.scale;
        if dist >= self.level.radius || dist < self.level.radius * 0.001 {
            return (dist, None);
        }
        let mut q = Vec3(p.0.clamp(-6., 6.), p.1.clamp(-6., 6.), p.2.clamp(-6., 6.));
        for &(signs, Vec3(a, b, c)) in history.iter().rev() {
            let x = (q.0 - self.shift.0) / self.level.scale;
            let y = (q.1 - self.shift.1) / self.level.scale;
            let z = (q.2 - self.shift.2) / self.level.scale;
            let Vec3(mut u, mut v, mut w) = Vec3(x, cx * y - sx * z, cx * z + sx * y);
            if a.min(b) < a.max(b).min(c) {
                std::mem::swap(&mut v, &mut w);
            }
            if a.max(b) < c {
                std::mem::swap(&mut u, &mut w);
            }
            if a < b {
                std::mem::swap(&mut u, &mut v);
            }
            q = Vec3(cz * u - sz * v, cz * v + sz * u, w);
            if signs.0 < 0. {
                q.0 = -q.0;
            }
            if signs.1 < 0. {
                q.1 = -q.1;
            }
            if signs.2 < 0. {
                q.2 = -q.2;
            }
        }
        (dist, Some(q))
    }
}

struct Run {
    right: Vec3,
    up: Vec3,
    pos: Vec3,
    vel: Vec3,
    world: Fractal,
    frames: u32,
    pending: f64,
    finished: bool,
    impact: f32,
}

impl Run {
    fn new(level: &'static Level) -> Self {
        Self {
            right: Vec3(1., 0., 0.),
            up: Vec3(0., 1., 0.),
            pos: level.start,
            vel: Vec3::default(),
            world: Fractal::new(level),
            frames: 0,
            pending: 0.,
            finished: false,
            impact: 0.,
        }
    }

    fn at_flag(&self) -> bool {
        let level = self.world.level;
        let Vec3(dx, dy, dz) = self.pos.add(level.flag.scale(-1.));
        let height = if level.planet { -dy } else { dy };
        (0.0..=7. * level.radius).contains(&height)
            && dx * dx + dz * dz < 6. * level.radius * level.radius
    }

    // One original 60 Hz frame. Input is applied after all six contacts.
    fn step(&mut self, x: f32, z: f32) -> i32 {
        let level = self.world.level;
        let radius = level.radius;
        let mut ground = false;
        for _ in 0..SUBSTEPS {
            let gravity = radius * 0.005 / SUBSTEPS as f32;
            if level.planet {
                self.vel = self.vel.add(self.pos.unit().scale(-gravity));
            } else {
                self.vel.1 -= gravity;
            }
            self.pos.0 += self.vel.0 / SUBSTEPS as f32;
            self.pos.1 += self.vel.1 / SUBSTEPS as f32;
            self.pos.2 += self.vel.2 / SUBSTEPS as f32;
            let (de, nearest) = self.world.sample(self.pos);
            if de < radius * 0.001 {
                return 2;
            }
            ground |= de < radius * 1.15;
            if let Some(point) = nearest {
                let d = point.add(self.pos.scale(-1.));
                let len = d.dot(d).sqrt();
                if len == 0. {
                    return 2;
                }
                let n = Vec3(d.0 / len, d.1 / len, d.2 / len);
                let dv = self.vel.dot(n);
                self.impact = self.impact.max(dv / radius);
                self.pos = self.pos.add(d.add(n.scale(-radius)));
                self.vel = self.vel.add(n.scale(-dv * 1.2));
            }
        }
        let force = radius * if ground { 0.008 } else { 0.004 };
        let norm = (x * x + z * z).sqrt().max(1.);
        self.vel = self
            .vel
            .add(
                self.right
                    .scale(x / norm)
                    .add(self.right.cross(self.up).scale(z / norm))
                    .scale(force),
            )
            .scale(if ground { 0.99 } else { 0.995 });
        if level.animation != [0.; 3] {
            self.world.animate(self.frames);
        }
        if self.pos.1 < level.kill_y {
            return 1;
        }
        if level.planet {
            // Parallel transport the local controls across the sphere, including the poles.
            self.up = self.pos.unit();
            let back = self.right.cross(self.up).unit();
            self.right = self.up.cross(back).unit();
        }
        self.finished = self.at_flag();
        if !self.finished {
            self.frames += 1;
        }
        0
    }
}

thread_local! {
    static RUN: RefCell<Run> = RefCell::new(Run::new(&LEVELS[0]));
    static STATE: RefCell<[[f32;4];10]> = RefCell::new([[0.;4];10]);
}

#[no_mangle]
pub extern "C" fn level_count() -> usize {
    LEVELS.len()
}

#[no_mangle]
pub extern "C" fn level_name(index: usize) -> *const u8 {
    LEVELS
        .get(index)
        .map_or(std::ptr::null(), |l| l.name.as_ptr())
}

#[no_mangle]
pub extern "C" fn level_name_len(index: usize) -> usize {
    LEVELS.get(index).map_or(0, |l| l.name.len())
}

#[no_mangle]
pub extern "C" fn campaign_load(index: usize) -> *const f32 {
    let Some(level) = LEVELS.get(index) else {
        return std::ptr::null();
    };
    RUN.with(|run| *run.borrow_mut() = Run::new(level));
    campaign_advance(0., 0., 0.)
}

#[no_mangle]
pub extern "C" fn campaign_advance(seconds: f64, x: f32, z: f32) -> *const f32 {
    RUN.with(|cell| {
        let mut game = cell.borrow_mut();
        game.impact = 0.;
        let mut death = 0;
        game.pending += seconds.clamp(0., 0.25) * 60.;
        while !game.finished && game.pending >= 1. - 1e-9 {
            game.pending -= 1.;
            death = game.step(x, z);
            if death != 0 {
                *game = Run::new(game.world.level);
                break;
            }
        }
        STATE.with(|buf| {
            let mut out = buf.borrow_mut();
            let l = game.world.level;
            out[0] = game.pos.with_w(l.radius);
            out[1] = l.flag.with_w(if l.planet { -1. } else { 1. });
            out[2] = game.world.rotation;
            out[3] = game.world.shift.with_w(l.scale);
            out[4] = l.color.with_w(1. / game.world.scale);
            out[5] = [
                game.frames as f32,
                game.finished as u8 as f32,
                death as f32,
                game.impact,
            ];
            out[6] = game.vel.with_w(0.);
            out[7] = [l.yaw, l.orbit, game.world.ceiling, l.planet as u8 as f32];
            out[8] = game.right.with_w(0.);
            out[9] = game.up.with_w(0.);
            out.as_ptr().cast()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inverse_folds_return_a_contact_on_the_surface() {
        let world = Fractal::new(&LEVELS[0]);
        let p = LEVELS[0].start.add(Vec3(0., -0.003, 0.));
        let (distance, contact) = world.sample(p);
        let q = contact.expect("starting platform");
        let delta = q.add(p.scale(-1.));
        assert!((delta.dot(delta).sqrt() - distance).abs() < 0.00001);
        // Projecting back can cross a fold. Bound the residual by the
        // half-width of the final box in world space.
        assert!(
            world.sample(q).0.abs() < 6. / world.scale,
            "distance to folded surface {}",
            world.sample(q).0
        );
    }

    #[test]
    fn crossing_the_death_plane_ends_the_run() {
        let mut game = Run::new(&LEVELS[0]);
        game.pos = Vec3(8., -4.1, 0.);
        assert_eq!(game.step(0., 0.), 1);
    }

    #[test]
    fn finish_cylinder_follows_the_flag_on_every_level() {
        for level in &LEVELS {
            let mut game = Run::new(level);
            let r = level.radius;
            let h = if level.planet { -r } else { r };
            for (dx, dy, expected) in [
                (0., 4. * h, true),
                (0., -h, false),
                (0., 8. * h, false),
                (3. * r, 2. * h, false),
            ] {
                game.pos = level.flag.add(Vec3(dx, dy, 0.));
                assert_eq!(game.at_flag(), expected, "{}", level.name);
            }
        }
    }

    #[test]
    fn planet_controls_stay_tangent() {
        for l in LEVELS.iter().filter(|l| l.planet) {
            let mut game = Run::new(l);
            for _ in 0..180 {
                if game.step(0., 1.) != 0 {
                    break;
                }
                assert!(game.up.dot(game.right).abs() < 1e-5);
                assert!((game.right.dot(game.right) - 1.).abs() < 1e-5);
                assert!(game.pos.unit().dot(game.up) > 0.99999);
            }
            assert!(game.frames > 10);
        }
    }
}
