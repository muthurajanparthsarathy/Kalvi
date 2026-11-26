/**
 * Dev only: LMS demo courses for RVS College (RC), built with the LMS's own services so every rule applies.
 *   npm run demo:lms -w server
 * - 17 courses across the college: the current-semester subjects of every department's 2nd and
 *   3rd years (CSE, ECE, EEE, MECH, CIVIL) and Java for CSE; Python, English, Maths, Physics and Chemistry for every
 *   first year; Aptitude for every final year — each with a Unit → Topic → Subtopic outline
 * - Programs and combined exercises in some (Java written and checked by the teacher; Python run in the browser)
 * - I Do notes and links; a We Do exercise, a You Do quiz (marked automatically) and a You Do assignment, published
 * - Teachers (and an assistant / editor) enrolled; students enrolled by batch (kept as bulk enrolments)
 * - A few students' hand-ins: quizzes marked automatically, assignments waiting in the teacher's Submissions
 * - Staff with college roles in their department's courses, as editors: a "Program Coordinator" role (one senior
 *   professor a department, made from the LMS Coordinator template), the HOD, and anyone holding "Course Coordinator"
 * - Bulk enrolments synced, so students who joined a batch since are in its courses
 * Courses are published after their work, so students aren't sent a notice for each one.
 * Safe to run again: a course whose code is already there is left as it is. Refuses to run in production.
 */
import { prisma } from '../src/db/prisma.js';
import { loadModules } from '../src/core/modules/registry.js';
import { loadAccess } from '../src/core/permissions/access.js';
import { assignRole, createRole, roleCreate } from '../src/college/roles.js';
import { clock } from '../src/lib/clock.js';
import type { Ctx } from '../src/modules/lms/common.js';
import * as courses from '../src/modules/lms/courses.js';
import * as content from '../src/modules/lms/content.js';
import * as enrol from '../src/modules/lms/enrolment.js';
import * as work from '../src/modules/lms/work.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo LMS courses in production.');
  process.exit(1);
}

const ADMIN = process.env.LMS_ADMIN_EMAIL || 'latha.08@rvscollege.test';
const LEVELS = ['Unit', 'Topic', 'Subtopic'];

/** Test cases of the programs below — worked out by running reference solutions. */
const TESTS: Record<string, Array<{ input: string; output: string }>> = {"det2": [{"input": "1 2\n3 4", "output": "-2\n5"}, {"input": "2 0\n0 3", "output": "6\n5"}, {"input": "5 7\n2 3", "output": "1\n8"}], "projectile": [{"input": "20\n45", "output": "40.77"}, {"input": "10\n30", "output": "8.83"}, {"input": "15\n60", "output": "19.86"}], "ph": [{"input": "1e-7", "output": "7.00"}, {"input": "0.01", "output": "2.00"}, {"input": "3.2e-5", "output": "4.49"}], "digits": [{"input": "1234", "output": "10"}, {"input": "9", "output": "9"}, {"input": "1005", "output": "6"}], "largest": [{"input": "3\n9\n5", "output": "9"}, {"input": "-1\n-7\n-3", "output": "-1"}, {"input": "4\n4\n2", "output": "4"}], "rectangle": [{"input": "4\n5", "output": "20\n18"}, {"input": "7\n3", "output": "21\n20"}, {"input": "1\n1", "output": "1\n4"}]};

/** A topic, or a topic with its subtopics. */
type Topic = string | [string, string[]];
type Q = { prompt: string; options: string[]; right: number[] };
type Demo = {
  code: string;
  title: string;
  description: string;
  dept: string | null;
  batch: string;
  semester: number;
  /** Outline levels, when not Unit → Topic → Subtopic. */
  levels?: string[];
  teachers: Array<[email: string, role: 'TEACHER' | 'EDITOR' | 'ASSISTANT']>;
  units: Array<[string, Topic[]]>;
  note: { title: string; body: string };
  link?: { title: string; url: string };
  quiz: { single: Q; tf: { prompt: string; answer: boolean }; multiple: Q };
  weDo: { title: string; prompt: string; accepted: string[] };
  youDo: { title: string; prompt: string; file: boolean };
  /** How many students hand in the assignment (it then waits for marking). */
  handIns?: number;
  /** More exercises — programs, combined ones — on an outline item (by its title). */
  extras?: Extra[];
};
type Extra = {
  phase: 'WE_DO' | 'YOU_DO';
  kind: 'ASSIGNMENT' | 'ASSESSMENT';
  content: 'QUIZ' | 'PROGRAM' | 'COMBINED';
  title: string;
  instructions: string;
  node: string;
  dueIn?: number;
  attempts?: number;
  timeLimit?: number;
  /** As the question form takes them (content.questionInput). */
  questions: Array<Record<string, unknown>>;
};

const DEMOS: Demo[] = [
  {
    code: 'CS3301',
    title: 'Data Structures',
    description: 'Lists, stacks, queues, trees, graphs, sorting and hashing — how data is organised and why it matters for speed.',
    dept: 'CSE',
    batch: '2025–2029',
    semester: 3,
    teachers: [
      ['arvind.24@rvscollege.test', 'TEACHER'],
      ['deepa.25@rvscollege.test', 'ASSISTANT'],
    ],
    units: [
      ['Lists', ['Abstract data types', 'Array implementation of lists', ['Linked lists', ['Singly linked lists', 'Doubly linked lists', 'Circular linked lists']], 'Applications of lists']],
      ['Stacks and Queues', [['Stack ADT', ['Push and pop', 'Balancing symbols', 'Infix to postfix']], 'Queue ADT', 'Circular queue', 'Priority queue']],
      ['Trees', ['Tree terminology', 'Binary trees', ['Binary search trees', ['Insertion', 'Deletion', 'Traversals']], 'AVL trees', 'Heaps']],
      ['Graphs', ['Representation of graphs', 'Breadth-first search', 'Depth-first search', 'Topological sort', 'Shortest path (Dijkstra)']],
      ['Searching, Sorting and Hashing', ['Linear and binary search', 'Insertion sort', 'Quick sort', 'Merge sort', ['Hashing', ['Separate chaining', 'Open addressing']]]],
    ],
    note: {
      title: 'Linked lists — class notes',
      body: 'A linked list stores items in nodes; each node keeps its value and a pointer to the next node.\n\nInserting at the head takes constant time, but reaching the k-th item means walking from the head, so it takes O(k).\n\nA doubly linked list also keeps a pointer to the previous node, so it can be walked both ways.',
    },
    link: { title: 'Linked list (reading)', url: 'https://en.wikipedia.org/wiki/Linked_list' },
    quiz: {
      single: { prompt: 'Which operation takes O(1) time on a singly linked list?', options: ['Insert at the head', 'Search for a value', 'Insert at the tail (no tail pointer)', 'Read the k-th item'], right: [0] },
      tf: { prompt: 'A doubly linked list node keeps pointers to both the next and the previous node.', answer: true },
      multiple: { prompt: 'Which of these are linear data structures?', options: ['Array', 'Linked list', 'Binary tree', 'Queue'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — reversing a linked list', prompt: 'What is the time complexity of reversing a singly linked list of n nodes? (Big-O)', accepted: ['O(n)', 'n'] },
    youDo: { title: 'Assignment 1 — stack applications', prompt: 'Convert the infix expression (A + B) * C - D / E to postfix and show the stack after each step.', file: true },
    handIns: 2,
  },
  {
    code: 'CS3591',
    title: 'Computer Networks',
    description: 'How data moves across networks — from the application layer down to links and cables.',
    dept: 'CSE',
    batch: '2024–2028',
    semester: 5,
    teachers: [['priya.23@rvscollege.test', 'TEACHER']],
    units: [
      ['Introduction and Application Layer', ['Network types and topologies', 'OSI and TCP/IP models', 'HTTP', 'DNS', 'Email (SMTP)']],
      ['Transport Layer', ['UDP', ['TCP', ['Connection set-up', 'Flow control', 'Congestion control']], 'Ports and sockets']],
      ['Network Layer', [['IPv4 addressing', ['Subnetting', 'CIDR']], 'IPv6', ['Routing', ['Distance vector', 'Link state']]]],
      ['Data Link and Physical Layers', ['Framing', 'Error detection (CRC)', 'Ethernet', 'Wireless LANs']],
    ],
    note: { title: 'The layers in one page', body: 'Application: what the user’s program speaks (HTTP, DNS).\n\nTransport: process to process — TCP is reliable and ordered, UDP is fast and simple.\n\nNetwork: host to host across networks (IP, routing). Link: one hop at a time (Ethernet, Wi-Fi).' },
    link: { title: 'OSI model (reading)', url: 'https://en.wikipedia.org/wiki/OSI_model' },
    quiz: {
      single: { prompt: 'Which layer does TCP belong to?', options: ['Transport', 'Network', 'Application', 'Data link'], right: [0] },
      tf: { prompt: 'DNS turns domain names into IP addresses.', answer: true },
      multiple: { prompt: 'Which of these protocols run over TCP?', options: ['HTTP', 'SMTP', 'DNS (ordinary queries)', 'FTP'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — subnetting', prompt: 'How many usable host addresses does a /24 IPv4 subnet have?', accepted: ['254'] },
    youDo: { title: 'Assignment 1 — TCP connections', prompt: 'Explain the TCP three-way handshake and connection close, with a diagram.', file: true },
  },
  {
    code: 'EC3501',
    title: 'Wireless Communication',
    description: 'Cellular systems, radio propagation, modulation and multiple access for mobile networks.',
    dept: 'ECE',
    batch: '2024–2028',
    semester: 5,
    teachers: [
      ['gopinath.31@rvscollege.test', 'TEACHER'],
      ['naveen.33@rvscollege.test', 'ASSISTANT'],
    ],
    units: [
      ['The Cellular Concept', ['Frequency reuse', 'Channel assignment', 'Handoff', 'Interference and system capacity']],
      ['Mobile Radio Propagation', ['Free-space propagation', 'Reflection, diffraction and scattering', ['Small-scale fading', ['Multipath', 'Doppler spread']]]],
      ['Modulation Techniques', ['QPSK', 'MSK and GMSK', 'OFDM']],
      ['Multiple Access Techniques', ['FDMA', 'TDMA', 'CDMA', 'MIMO basics']],
    ],
    note: { title: 'Frequency reuse — class notes', body: 'A service area is split into cells; each cluster of N cells uses all the channels once.\n\nThe same channels are used again in cells far enough apart, so a small spectrum serves many users. A smaller N means more capacity but more co-channel interference.' },
    link: { title: 'OFDM (reading)', url: 'https://en.wikipedia.org/wiki/Orthogonal_frequency-division_multiplexing' },
    quiz: {
      single: { prompt: 'Frequency reuse in cellular systems mainly increases…', options: ['System capacity', 'Transmit power', 'Cell size', 'Battery life'], right: [0] },
      tf: { prompt: 'Handoff moves an ongoing call from one cell to another.', answer: true },
      multiple: { prompt: 'Which of these are multiple access techniques?', options: ['FDMA', 'TDMA', 'QPSK', 'CDMA'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — cluster size', prompt: 'For a cluster size N = 7, what is the frequency reuse factor? (write it as 1/N)', accepted: ['1/7'] },
    youDo: { title: 'Assignment 1 — multiple access', prompt: 'Compare FDMA, TDMA and CDMA, with one real system that uses each.', file: true },
  },
  {
    code: 'EE3501',
    title: 'Power System Analysis',
    description: 'Modelling power systems, load flow, fault analysis and stability.',
    dept: 'EEE',
    batch: '2024–2028',
    semester: 5,
    teachers: [['jagan.38@rvscollege.test', 'TEACHER']],
    units: [
      ['Power System Modelling', ['Single-line diagram', 'Per-unit system', 'Impedance and reactance diagrams']],
      ['Power Flow Analysis', ['Bus classification', 'Gauss–Seidel method', 'Newton–Raphson method']],
      ['Balanced Fault Analysis', ['Symmetrical faults', 'Short-circuit capacity', 'Building the Z-bus']],
      ['Unbalanced Fault Analysis', ['Symmetrical components', 'Sequence networks', ['Unsymmetrical faults', ['Line-to-ground', 'Line-to-line', 'Double line-to-ground']]]],
      ['Stability Analysis', ['Swing equation', 'Equal area criterion']],
    ],
    note: { title: 'Per-unit system — class notes', body: 'Every quantity is divided by a chosen base: per-unit value = actual value / base value.\n\nWith one base MVA for the whole system and base kV following the transformer ratios, transformers disappear from the per-unit diagram.' },
    link: { title: 'Power-flow study (reading)', url: 'https://en.wikipedia.org/wiki/Power-flow_study' },
    quiz: {
      single: { prompt: 'In a load flow study, which quantities are given at the slack bus?', options: ['Voltage magnitude and angle', 'Real and reactive power', 'Real power and voltage magnitude', 'Reactive power and angle'], right: [0] },
      tf: { prompt: 'Newton–Raphson load flow usually needs fewer iterations than Gauss–Seidel.', answer: true },
      multiple: { prompt: 'Which of these faults are unsymmetrical?', options: ['Line-to-ground', 'Line-to-line', 'Three-phase', 'Double line-to-ground'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — per-unit values', prompt: 'In the per-unit system, what is the per-unit value of the base quantity itself?', accepted: ['1', '1.0', 'one'] },
    youDo: { title: 'Assignment 1 — Newton–Raphson load flow', prompt: 'Explain the steps of the Newton–Raphson load flow method, with a flowchart.', file: true },
  },
  {
    code: 'ME3591',
    title: 'Design of Machine Elements',
    description: 'Designing shafts, joints, springs and bearings safely and economically.',
    dept: 'MECH',
    batch: '2024–2028',
    semester: 5,
    teachers: [['dinesh.45@rvscollege.test', 'TEACHER']],
    units: [
      ['Fundamentals of Design', ['Design process', 'Factor of safety', 'Stress concentration', 'Theories of failure']],
      ['Shafts and Couplings', [['Design of shafts', ['Based on strength', 'Based on rigidity']], 'Keys', 'Rigid and flexible couplings']],
      ['Temporary and Permanent Joints', ['Bolted joints', 'Welded joints', 'Riveted joints']],
      ['Springs and Levers', ['Helical springs', 'Leaf springs', 'Levers']],
      ['Bearings', ['Sliding contact bearings', 'Rolling contact bearings']],
    ],
    note: { title: 'Factor of safety — class notes', body: 'Factor of safety = failure stress / allowable (working) stress.\n\nUse the yield stress for ductile materials and the ultimate stress for brittle ones. A higher factor covers uncertain loads and materials, at the cost of weight and price.' },
    link: { title: 'Stress concentration (reading)', url: 'https://en.wikipedia.org/wiki/Stress_concentration' },
    quiz: {
      single: { prompt: 'Factor of safety is the ratio of…', options: ['Failure stress to working stress', 'Working stress to failure stress', 'Load to area', 'Strain to stress'], right: [0] },
      tf: { prompt: 'A sudden change in cross-section causes stress concentration.', answer: true },
      multiple: { prompt: 'Which of these are permanent joints?', options: ['Welded', 'Riveted', 'Bolted', 'Adhesive-bonded'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — allowable stress', prompt: 'The ultimate stress is 600 MPa and the factor of safety is 3. What is the allowable stress in MPa?', accepted: ['200', '200 MPa'] },
    youDo: { title: 'Assignment 1 — shaft design', prompt: 'Design a solid shaft to transmit 20 kW at 300 rpm, allowable shear stress 40 MPa. Show each step.', file: true },
  },
  {
    code: 'CE3501',
    title: 'Design of Reinforced Concrete Structural Elements',
    description: 'Limit state design of RC beams, slabs, columns and footings to IS 456.',
    dept: 'CIVIL',
    batch: '2024–2028',
    semester: 5,
    teachers: [['bhuvana.54@rvscollege.test', 'TEACHER']],
    units: [
      ['Limit State Design', ['Philosophy of limit state design', 'Partial safety factors', 'Characteristic loads and strengths']],
      ['Design of Beams', ['Singly reinforced beams', 'Doubly reinforced beams', 'Flanged (T and L) beams']],
      ['Shear, Bond and Torsion', ['Shear reinforcement', 'Development length', 'Torsion']],
      ['Design of Slabs', ['One-way slabs', 'Two-way slabs']],
      ['Columns and Footings', [['Short columns', ['Axial load', 'Uniaxial bending']], 'Isolated footings']],
    ],
    note: { title: 'Limit states — class notes', body: 'A structure must not collapse (limit state of collapse) and must stay fit for use (limit states of serviceability: deflection, cracking, vibration).\n\nIS 456 uses partial safety factors: 1.5 for concrete, 1.15 for steel, and 1.5 on dead + live loads.' },
    link: { title: 'Limit state design (reading)', url: 'https://en.wikipedia.org/wiki/Limit_state_design' },
    quiz: {
      single: { prompt: 'In IS 456 limit state design, the partial safety factor for concrete is…', options: ['1.5', '1.15', '1.0', '2.0'], right: [0] },
      tf: { prompt: 'A slab whose longer span is more than twice its shorter span is designed as a one-way slab.', answer: true },
      multiple: { prompt: 'Which of these are limit states of serviceability?', options: ['Deflection', 'Cracking', 'Collapse', 'Vibration'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — safety factors', prompt: 'What is the partial safety factor for steel in IS 456?', accepted: ['1.15'] },
    youDo: { title: 'Assignment 1 — beam design', prompt: 'Design a singly reinforced beam for a simply supported span of 5 m carrying 20 kN/m (M20 concrete, Fe415 steel).', file: true },
  },
  {
    code: 'EC3354',
    title: 'Signals and Systems',
    description: 'Describing signals and the systems that change them — in time, in frequency, and in samples.',
    dept: 'ECE',
    batch: '2025–2029',
    semester: 3,
    teachers: [['vijay.32@rvscollege.test', 'TEACHER']],
    units: [
      ['Classification of Signals and Systems', ['Continuous and discrete-time signals', ['Standard signals', ['Unit step', 'Unit impulse', 'Ramp']], 'Classification of systems']],
      ['Fourier Series and Fourier Transform', ['Fourier series', 'Fourier transform', 'Properties of the Fourier transform']],
      ['Laplace Transform', ['Laplace transform', 'Region of convergence', 'Analysis of LTI systems']],
      ['Discrete-Time Signals and the Z-Transform', ['Sampling theorem', 'Z-transform', 'Inverse Z-transform']],
    ],
    note: { title: 'Sampling theorem — class notes', body: 'A signal whose highest frequency is fm can be rebuilt from its samples when they are taken at fs ≥ 2fm (the Nyquist rate).\n\nSample slower and the high frequencies fold back as false low ones — aliasing. That is why audio is sampled at 44.1 kHz for sound up to about 20 kHz.' },
    link: { title: 'Nyquist–Shannon sampling theorem (reading)', url: 'https://en.wikipedia.org/wiki/Nyquist%E2%80%93Shannon_sampling_theorem' },
    quiz: {
      single: { prompt: 'The Nyquist rate for a signal band-limited to 4 kHz is…', options: ['8 kHz', '4 kHz', '2 kHz', '16 kHz'], right: [0] },
      tf: { prompt: 'The unit impulse is the derivative of the unit step.', answer: true },
      multiple: { prompt: 'Which of these systems are linear?', options: ['y(t) = 2x(t)', 'y(t) = x(t)²', 'y(t) = x(t) + dx/dt', 'y(t) = x(t) + 3'], right: [0, 2] },
    },
    weDo: { title: 'Worked example — aliasing', prompt: 'A signal is sampled at 10 kHz. What is the highest frequency (in kHz) it can contain without aliasing?', accepted: ['5', '5 kHz'] },
    youDo: { title: 'Assignment 1 — Fourier transform', prompt: 'Find the Fourier transform of a rectangular pulse and sketch its spectrum.', file: true },
  },
  {
    code: 'EE3301',
    title: 'Electromagnetic Fields',
    description: 'Electric and magnetic fields, Maxwell’s equations and electromagnetic waves.',
    dept: 'EEE',
    batch: '2025–2029',
    semester: 3,
    teachers: [['pradeep.39@rvscollege.test', 'TEACHER']],
    units: [
      ['Electrostatics I', ['Vector calculus review', 'Coulomb’s law', 'Electric field intensity', 'Gauss’s law']],
      ['Electrostatics II', ['Electric potential', 'Capacitance', 'Boundary conditions']],
      ['Magnetostatics', ['Biot–Savart law', 'Ampère’s circuital law', 'Magnetic flux density', 'Inductance']],
      ['Electrodynamic Fields', ['Faraday’s law', 'Displacement current', ['Maxwell’s equations', ['Point form', 'Integral form']]]],
      ['Electromagnetic Waves', ['Wave equation', 'Plane waves', 'Poynting vector']],
    ],
    note: { title: 'Gauss’s law — class notes', body: 'The total electric flux out of any closed surface equals the charge it encloses: ∮ D · dS = Q.\n\nPick a surface on which D is the same everywhere — a sphere around a point charge, a cylinder around a line charge, a pillbox at a sheet — and the integral becomes D × area.' },
    link: { title: 'Maxwell’s equations (reading)', url: 'https://en.wikipedia.org/wiki/Maxwell%27s_equations' },
    quiz: {
      single: { prompt: 'Gauss’s law relates the electric flux through a closed surface to…', options: ['The charge enclosed', 'The current enclosed', 'The magnetic flux', 'The potential difference'], right: [0] },
      tf: { prompt: 'Magnetic field lines always form closed loops.', answer: true },
      multiple: { prompt: 'Which of these are among Maxwell’s equations?', options: ['Gauss’s law', 'Faraday’s law', 'Ohm’s law', 'Ampère–Maxwell law'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — units', prompt: 'What is the SI unit of electric flux density D?', accepted: ['C/m^2', 'C/m²', 'C/m2', 'coulomb per square metre'] },
    youDo: { title: 'Assignment 1 — line charge', prompt: 'Using Gauss’s law, derive the electric field of an infinite line charge.', file: true },
  },
  {
    code: 'ME3351',
    title: 'Engineering Mechanics',
    description: 'Forces and equilibrium, properties of surfaces, friction, and the motion of particles.',
    dept: 'MECH',
    batch: '2025–2029',
    semester: 3,
    teachers: [['ramya.47@rvscollege.test', 'TEACHER']],
    units: [
      ['Statics of Particles', ['Forces and resultants', 'Equilibrium of a particle', 'Free body diagrams']],
      ['Equilibrium of Rigid Bodies', ['Moments and couples', 'Supports and reactions', 'Equilibrium in two dimensions']],
      ['Properties of Surfaces and Solids', ['Centroid', ['Moment of inertia', ['Parallel axis theorem', 'Perpendicular axis theorem']]]],
      ['Friction', ['Laws of friction', 'Ladder friction', 'Wedge friction']],
      ['Dynamics of Particles', ['Kinematics', 'Newton’s second law', 'Work–energy principle', 'Impulse and momentum']],
    ],
    note: { title: 'Free body diagrams — class notes', body: 'Draw the body on its own, then every force on it: its weight, the reactions at supports, friction, and the loads applied.\n\nFor equilibrium in two dimensions: ΣFx = 0, ΣFy = 0 and ΣM = 0 about any point.' },
    link: { title: 'Free body diagram (reading)', url: 'https://en.wikipedia.org/wiki/Free_body_diagram' },
    quiz: {
      single: { prompt: 'For a particle in equilibrium, the resultant force on it is…', options: ['Zero', 'Equal to its weight', 'At its maximum', 'Along its motion'], right: [0] },
      tf: { prompt: 'The coefficient of static friction is usually larger than the coefficient of kinetic friction.', answer: true },
      multiple: { prompt: 'Which of these are vector quantities?', options: ['Force', 'Mass', 'Velocity', 'Moment'], right: [0, 2, 3] },
    },
    weDo: { title: 'Worked example — moments', prompt: 'A 10 N force acts 0.5 m from a hinge, at right angles to the arm. What is its moment in N·m?', accepted: ['5', '5 N·m', '5 Nm', '5 N m'] },
    youDo: { title: 'Assignment 1 — centroid', prompt: 'Find the centroid of an L-section of your own dimensions, showing every step.', file: true },
  },
  {
    code: 'CE3301',
    title: 'Fluid Mechanics',
    description: 'Fluids at rest and in motion: pressure, buoyancy, Bernoulli’s equation and flow through pipes.',
    dept: 'CIVIL',
    batch: '2025–2029',
    semester: 3,
    teachers: [['lokesh.53@rvscollege.test', 'TEACHER']],
    units: [
      ['Fluid Properties and Statics', ['Properties of fluids', ['Pressure measurement', ['Piezometer', 'U-tube manometer']], 'Hydrostatic forces on surfaces']],
      ['Buoyancy and Fluid Kinematics', ['Buoyancy and floatation', 'Types of flow', 'Continuity equation']],
      ['Fluid Dynamics', ['Euler’s equation', 'Bernoulli’s equation', 'Venturimeter and orifice meter']],
      ['Flow Through Pipes', ['Laminar flow', 'Major and minor losses', 'Pipes in series and parallel']],
      ['Dimensional Analysis', ['Buckingham π theorem', 'Similitude and model studies']],
    ],
    note: { title: 'Bernoulli’s equation — class notes', body: 'Along a streamline of steady, incompressible, frictionless flow: p/ρg + v²/2g + z = constant.\n\nEach term is a head in metres — pressure head, velocity head and datum head. Where a pipe narrows, the speed rises and the pressure falls: that is how a venturimeter measures flow.' },
    link: { title: 'Bernoulli’s principle (reading)', url: 'https://en.wikipedia.org/wiki/Bernoulli%27s_principle' },
    quiz: {
      single: { prompt: 'The continuity equation comes from conservation of…', options: ['Mass', 'Energy', 'Momentum', 'Pressure'], right: [0] },
      tf: { prompt: 'In laminar pipe flow, the Reynolds number is below about 2000.', answer: true },
      multiple: { prompt: 'Which of these measure the flow rate in a pipe?', options: ['Venturimeter', 'Orifice meter', 'Piezometer', 'Rotameter'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — discharge', prompt: 'Water flows at 2 m/s through a pipe of area 0.1 m². What is the discharge in m³/s?', accepted: ['0.2', '0.2 m3/s', '0.2 m³/s'] },
    youDo: { title: 'Assignment 1 — Bernoulli’s equation', prompt: 'Derive Bernoulli’s equation from Euler’s equation and state its assumptions.', file: true },
  },
  {
    code: 'GE3151',
    title: 'Problem Solving and Python Programming',
    description: 'Thinking in steps, then writing it in Python — for every first-year student.',
    dept: null,
    batch: '2026–2030',
    semester: 1,
    teachers: [
      ['yamini.26@rvscollege.test', 'TEACHER'],
      ['arvind.24@rvscollege.test', 'EDITOR'],
    ],
    units: [
      ['Computational Thinking', ['Algorithms', 'Flowcharts and pseudocode', 'Simple strategies: iteration and recursion']],
      ['Data, Expressions and Statements', ['Values and types', 'Variables and expressions', 'Input and output']],
      ['Control Flow and Functions', ['Conditionals', ['Loops', ['while', 'for', 'break and continue']], 'Functions', 'Recursion']],
      ['Lists, Tuples and Dictionaries', ['Lists', 'Tuples', 'Dictionaries', 'List comprehensions']],
      ['Files, Modules and Packages', ['Files', 'Exceptions', 'Modules and packages']],
    ],
    note: { title: 'Your first Python program', body: 'Open IDLE (or any editor), type print("Hello, RVS!") and run it.\n\nname = input("Your name: ") reads a line from the keyboard; print("Hello", name) shows it. Everything input() returns is text — use int() to turn it into a number.' },
    link: { title: 'The Python tutorial', url: 'https://docs.python.org/3/tutorial/' },
    quiz: {
      single: { prompt: 'What does print(len("kalvi")) show?', options: ['5', '4', '6', 'kalvi'], right: [0] },
      tf: { prompt: 'A Python list can hold values of different types.', answer: true },
      multiple: { prompt: 'Which of these are loops in Python?', options: ['for', 'while', 'repeat … until', 'do … while'], right: [0, 1] },
    },
    weDo: { title: 'Worked example — integer division', prompt: 'What is the value of 7 // 2 in Python?', accepted: ['3'] },
    youDo: { title: 'Assignment 1 — largest of three', prompt: 'Write a Python function that returns the largest of three numbers, and explain how it works. Upload your .py file.', file: true },
    handIns: 2,
  },
  {
    code: 'APT701',
    title: 'Aptitude and Reasoning',
    description: 'Placement preparation for final-year students of every department: quantitative aptitude, reasoning, verbal ability and interviews.',
    dept: null,
    batch: '2023–2027',
    semester: 7,
    levels: ['Module', 'Topic'],
    teachers: [['hari.11@rvscollege.test', 'TEACHER']],
    units: [
      ['Quantitative Aptitude', ['Percentages', 'Profit and loss', 'Time and work', 'Time, speed and distance']],
      ['Logical Reasoning', ['Number series', 'Coding–decoding', 'Blood relations', 'Seating arrangement']],
      ['Verbal Ability', ['Reading comprehension', 'Sentence correction', 'Synonyms and antonyms']],
      ['Interview Preparation', ['Resume writing', 'Group discussion', 'HR interview questions']],
    ],
    note: { title: 'Percentages — shortcuts', body: 'Percentage change = (new − old) / old × 100.\n\nA rise of x% followed by a fall of x% is a net fall of x²/100 %. 12.5% = 1/8, 16.66% = 1/6, 33.33% = 1/3 — learn these fractions by heart.' },
    quiz: {
      single: { prompt: 'A price rises from ₹200 to ₹250. What is the percentage increase?', options: ['25%', '20%', '50%', '30%'], right: [0] },
      tf: { prompt: 'If A finishes a job in 10 days and B in 15 days, together they finish it in 6 days.', answer: true },
      multiple: { prompt: 'Which of these are prime numbers?', options: ['7', '9', '11', '13'], right: [0, 2, 3] },
    },
    weDo: { title: 'Worked example — speed', prompt: 'A train covers 300 km in 5 hours. What is its speed in km/h?', accepted: ['60', '60 km/h'] },
    youDo: { title: 'Self-introduction for the HR round', prompt: 'Write a self-introduction of about 150 words for an HR interview.', file: false },
  },
  {
    code: 'CS3391',
    title: 'Object Oriented Programming',
    description: 'Java and object-oriented programming: classes and objects, inheritance and interfaces, exceptions, generics and JavaFX.',
    dept: 'CSE',
    batch: '2025–2029',
    semester: 3,
    teachers: [
      ['priya.23@rvscollege.test', 'TEACHER'],
      ['deepa.25@rvscollege.test', 'ASSISTANT'],
    ],
    units: [
      ['Introduction to OOP and Java', ['Classes and objects', 'Constructors', ['Java basics', ['Data types', 'Operators', 'Control statements']], 'Arrays']],
      ['Inheritance, Packages and Interfaces', ['Inheritance', 'Method overriding', 'Abstract classes', 'Interfaces']],
      ['Exception Handling and Multithreading', ['Exceptions', 'try, catch and finally', 'Threads']],
      ['I/O, Generics and Strings', ['Streams', 'Generics', 'String handling']],
      ['JavaFX', ['JavaFX basics', 'Event handling', 'Layouts']],
    ],
    note: { title: 'Your first Java program', body: 'Every Java program starts in main, inside a class: public class Main { public static void main(String[] args) { … } }.\n\nRead input with Scanner in = new Scanner(System.in); int n = in.nextInt(); and print with System.out.println(n);. Save it as Main.java, compile with javac Main.java and run with java Main.' },
    link: { title: 'Object-oriented programming concepts (Oracle tutorial)', url: 'https://docs.oracle.com/javase/tutorial/java/concepts/index.html' },
    quiz: {
      single: { prompt: 'Which keyword makes a class inherit from another class?', options: ['extends', 'implements', 'inherits', 'super'], right: [0] },
      tf: { prompt: 'A Java class can implement more than one interface.', answer: true },
      multiple: { prompt: 'Which of these are principles of object-oriented programming?', options: ['Encapsulation', 'Inheritance', 'Compilation', 'Polymorphism'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — constructors', prompt: 'What is the name of a constructor of the class Student?', accepted: ['Student', 'Student()'] },
    youDo: { title: 'Assignment 1 — inheritance', prompt: 'Explain method overriding with a Java example: a class Shape with a method area(), and its subclasses Circle and Rectangle.', file: true },
    extras: [
      {
        phase: 'WE_DO',
        kind: 'ASSIGNMENT',
        content: 'PROGRAM',
        title: 'Lab 1 — Java basics',
        instructions: 'We write these together in the lab. Java isn’t run in the browser — write your program, check it with the test cases on your own machine, then hand it in; your teacher checks it.',
        node: 'Java basics',
        questions: [
          {
            type: 'CODE',
            prompt: 'Sum of digits. Read an integer n and print the sum of its digits.\n\nExample: 1234 → 10',
            marks: 3,
            config: {
              language: 'java',
              starter: 'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        int n = in.nextInt();\n        // print the sum of the digits of n\n    }\n}\n',
              tests: TESTS.digits,
            },
          },
          {
            type: 'CODE',
            prompt: 'Largest of three. Read three integers, one per line, and print the largest.\n\nExample: 3, 9, 5 → 9',
            marks: 3,
            config: {
              language: 'java',
              starter: 'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        int a = in.nextInt(), b = in.nextInt(), c = in.nextInt();\n        // print the largest\n    }\n}\n',
              tests: TESTS.largest,
            },
          },
        ],
      },
      {
        phase: 'YOU_DO',
        kind: 'ASSIGNMENT',
        content: 'COMBINED',
        title: 'Assignment 2 — classes and objects',
        instructions: 'One question, then a short class to write. Hand it in by the due date.',
        node: 'Classes and objects',
        dueIn: 12,
        questions: [
          { type: 'SINGLE', prompt: 'What does the new keyword do in Java?', options: [{ id: 'a', text: 'Creates an object' }, { id: 'b', text: 'Declares a class' }, { id: 'c', text: 'Imports a package' }, { id: 'd', text: 'Ends a method' }], answer: 'a', marks: 1 },
          {
            type: 'CODE',
            prompt: 'Rectangle class. Finish the class Rectangle — its constructor, area() and perimeter(). main reads the length and breadth (integers, one per line) and prints the area, then the perimeter.\n\nExample: 4, 5 →\n20\n18',
            marks: 5,
            config: {
              language: 'java',
              starter: 'import java.util.Scanner;\n\nclass Rectangle {\n    int length, breadth;\n\n    Rectangle(int length, int breadth) {\n        // set the fields\n    }\n\n    int area() {\n        return 0; // length × breadth\n    }\n\n    int perimeter() {\n        return 0; // 2 × (length + breadth)\n    }\n}\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        Rectangle r = new Rectangle(in.nextInt(), in.nextInt());\n        System.out.println(r.area());\n        System.out.println(r.perimeter());\n    }\n}\n',
              tests: TESTS.rectangle,
            },
          },
        ],
      },
    ],
    handIns: 2,
  },
  {
    code: 'HS3151',
    title: 'Professional English – I',
    description: 'Listening, speaking, reading and writing for college and work — for every first-year student.',
    dept: null,
    batch: '2026–2030',
    semester: 1,
    teachers: [['sowmya.40@rvscollege.test', 'TEACHER']],
    units: [
      ['Introduction to Effective Communication', ['Listening for general information', 'Self-introduction', ['Reading', ['Skimming', 'Scanning']]]],
      ['Narration and Summation', ['Reading biographies and travelogues', 'Writing a paragraph', 'Tenses']],
      ['Description of a Process or Product', ['Writing instructions', 'Product descriptions', 'Passive voice']],
      ['Classification and Recommendations', ['Note-making', 'Writing recommendations', 'Modal verbs']],
      ['Expression', ['Writing a formal email', 'Letter of complaint', 'Word formation']],
    ],
    note: { title: 'Writing a formal email', body: 'Give it a clear subject line. Greet the reader — Dear Sir / Madam, or Dear Dr. Ravi. Say why you are writing in the first line.\n\nKeep the paragraphs short and polite, ask clearly for what you need, and end with a closing (Regards / Yours sincerely) and your name, class and roll number.' },
    link: { title: 'LearnEnglish (British Council)', url: 'https://learnenglish.britishcouncil.org/' },
    quiz: {
      single: { prompt: 'Choose the correct sentence.', options: ['She has been working here since 2020.', 'She is working here since 2020.', 'She work here since 2020.', 'She have worked here since 2020.'], right: [0] },
      tf: { prompt: 'Scanning means reading a text quickly to find one particular piece of information.', answer: true },
      multiple: { prompt: 'Which of these are modal verbs?', options: ['can', 'should', 'often', 'might'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — tenses', prompt: 'Fill in the blank with the right form of the verb: “By next June, I ___ (complete) my first year.”', accepted: ['will have completed'] },
    youDo: { title: 'Assignment 1 — a formal email', prompt: 'Write a formal email (120–150 words) to your Head of Department asking for permission to attend a two-day workshop on renewable energy.', file: false },
    handIns: 2,
  },
  {
    code: 'MA3151',
    title: 'Matrices and Calculus',
    description: 'Matrices, eigenvalues, differential and integral calculus, and multiple integrals — for every first-year student.',
    dept: null,
    batch: '2026–2030',
    semester: 1,
    teachers: [['suresh.30@rvscollege.test', 'TEACHER']],
    units: [
      ['Matrices', ['Eigenvalues and eigenvectors', 'Properties of eigenvalues', 'Cayley–Hamilton theorem', ['Diagonalisation', ['Orthogonal transformation', 'Quadratic forms']]]],
      ['Differential Calculus', ['Limits and continuity', 'Derivatives', 'Maxima and minima']],
      ['Functions of Several Variables', ['Partial derivatives', 'Jacobians', 'Taylor series']],
      ['Integral Calculus', ['Definite and indefinite integrals', 'Integration by parts', 'Partial fractions']],
      ['Multiple Integrals', ['Double integrals', 'Change of order of integration', 'Triple integrals']],
    ],
    note: { title: 'Eigenvalues — class notes', body: 'λ is an eigenvalue of A when det(A − λI) = 0; for each λ, the non-zero solutions of (A − λI)x = 0 are its eigenvectors.\n\nA quick check on your working: the sum of the eigenvalues is the trace of A (the sum of its diagonal), and their product is det A.' },
    link: { title: 'Eigenvalues and eigenvectors (reading)', url: 'https://en.wikipedia.org/wiki/Eigenvalues_and_eigenvectors' },
    quiz: {
      single: { prompt: 'The sum of the eigenvalues of a square matrix equals its…', options: ['Trace', 'Determinant', 'Rank', 'Order'], right: [0] },
      tf: { prompt: 'The eigenvalues of a triangular matrix are its diagonal entries.', answer: true },
      multiple: { prompt: 'If det A = 0, which of these are true?', options: ['A is singular', 'A has no inverse', '0 is an eigenvalue of A', 'Every eigenvalue of A is 1'], right: [0, 1, 2] },
    },
    weDo: { title: 'Worked example — determinant', prompt: 'Find det A for A = [[2, 3], [1, 4]].', accepted: ['5'] },
    youDo: { title: 'Assignment 1 — Cayley–Hamilton theorem', prompt: 'Verify the Cayley–Hamilton theorem for A = [[1, 2], [3, 4]], and use it to find A⁻¹.', file: true },
    extras: [
      {
        phase: 'YOU_DO',
        kind: 'ASSIGNMENT',
        content: 'COMBINED',
        title: 'Assignment 2 — matrices with Python',
        instructions: 'One question to work out, then a short Python program that checks your hand calculation. Run the tests before you hand it in.',
        node: 'Eigenvalues and eigenvectors',
        dueIn: 10,
        questions: [
          { type: 'SHORT', prompt: 'What is the product of the eigenvalues of [[2, 0], [0, 3]]?', answer: ['6'], marks: 2 },
          {
            type: 'CODE',
            prompt: 'Determinant and trace. Read a 2×2 matrix — a b on the first line, c d on the second (integers). Print its determinant ad − bc, then its trace a + d, on separate lines.\n\nExample input:\n1 2\n3 4\nOutput:\n-2\n5',
            marks: 3,
            config: { language: 'python', starter: 'a, b = map(int, input().split())\nc, d = map(int, input().split())\n', tests: TESTS.det2 },
          },
        ],
      },
    ],
    handIns: 1,
  },
  {
    code: 'PH3151',
    title: 'Engineering Physics',
    description: 'Mechanics, electromagnetic waves, oscillations, optics and lasers, and quantum mechanics — for every first-year student.',
    dept: null,
    batch: '2026–2030',
    semester: 1,
    teachers: [['muthu.37@rvscollege.test', 'TEACHER']],
    units: [
      ['Mechanics', ['Multi-particle dynamics', 'Rotation of rigid bodies', 'Moment of inertia']],
      ['Electromagnetic Waves', ['Maxwell’s equations', 'Wave equation', 'Energy and momentum of EM waves']],
      ['Oscillations, Optics and Lasers', ['Simple harmonic motion', 'Interference', ['Lasers', ['Population inversion', 'Nd-YAG laser', 'Semiconductor laser']]]],
      ['Basic Quantum Mechanics', ['Photons and the photoelectric effect', 'de Broglie waves', 'Schrödinger’s wave equation']],
      ['Applied Quantum Mechanics', ['Particle in a box', 'Tunnelling', 'Scanning tunnelling microscope']],
    ],
    note: { title: 'Projectile motion — revision', body: 'Launched with speed u at angle θ on level ground, a projectile’s range is R = u² sin 2θ / g, its time of flight T = 2u sin θ / g and its greatest height H = u² sin²θ / 2g.\n\nThe range is largest at θ = 45°, and two angles that add up to 90° give the same range.' },
    link: { title: 'Projectile motion (reading)', url: 'https://en.wikipedia.org/wiki/Projectile_motion' },
    quiz: {
      single: { prompt: 'The de Broglie wavelength of a particle of mass m moving at speed v is…', options: ['h / (m v)', 'm v / h', 'h m v', 'h / m'], right: [0] },
      tf: { prompt: 'A laser needs population inversion to work.', answer: true },
      multiple: { prompt: 'Which of these show the wave nature of light?', options: ['Interference', 'Diffraction', 'Photoelectric effect', 'Polarisation'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — moment of inertia', prompt: 'What is the moment of inertia (in kg·m²) of a thin ring of mass 2 kg and radius 0.5 m about its axis?', accepted: ['0.5', '0.50', '0.5 kg m2', '0.5 kg·m²'] },
    youDo: { title: 'Assignment 1 — lasers', prompt: 'Explain population inversion, then describe the construction and working of an Nd-YAG laser.', file: true },
    extras: [
      {
        phase: 'YOU_DO',
        kind: 'ASSESSMENT',
        content: 'PROGRAM',
        title: 'Lab 1 — projectile in Python',
        instructions: 'One program: work out the range of a projectile. You have 2 tries and 20 minutes.',
        node: 'Mechanics',
        dueIn: 7,
        attempts: 2,
        timeLimit: 20,
        questions: [
          {
            type: 'CODE',
            prompt: 'Range of a projectile. Read the launch speed u (m/s) and angle θ (degrees), one per line. Print the range R = u² sin 2θ / g, with g = 9.81, to 2 decimal places.\n\nExample: u = 20, θ = 45 → 40.77',
            marks: 5,
            config: { language: 'python', starter: 'import math\n\nu = float(input())\ntheta = float(input())\n', tests: TESTS.projectile },
          },
        ],
      },
    ],
    handIns: 1,
  },
  {
    code: 'CY3151',
    title: 'Engineering Chemistry',
    description: 'Water and its treatment, nanochemistry, phase rule and composites, fuels, and energy sources — for every first-year student.',
    dept: null,
    batch: '2026–2030',
    semester: 1,
    teachers: [['nirmala.50@rvscollege.test', 'TEACHER']],
    units: [
      ['Water and its Treatment', ['Hardness of water', 'Boiler troubles', ['Water softening', ['Zeolite process', 'Demineralisation']], 'Desalination']],
      ['Nanochemistry', ['Nanomaterials', 'Synthesis of nanoparticles', 'Applications of nanomaterials']],
      ['Phase Rule and Composites', ['Phase rule', 'One-component systems', 'Composites']],
      ['Fuels and Combustion', ['Coal and coke', 'Petroleum', 'Calorific value']],
      ['Energy Sources and Storage', ['Nuclear energy', 'Batteries', 'Fuel cells']],
    ],
    note: { title: 'Hardness of water — class notes', body: 'Temporary hardness comes from the bicarbonates of calcium and magnesium and is removed by boiling; permanent hardness comes from their chlorides and sulphates and needs treatment.\n\nHardness is given in ppm (mg / L) as CaCO₃ equivalents.' },
    link: { title: 'Hard water (reading)', url: 'https://en.wikipedia.org/wiki/Hard_water' },
    quiz: {
      single: { prompt: 'Temporary hardness of water is caused by…', options: ['Bicarbonates of calcium and magnesium', 'Chlorides of calcium and magnesium', 'Sulphates of sodium', 'Nitrates of potassium'], right: [0] },
      tf: { prompt: 'A fuel cell turns the chemical energy of a fuel straight into electricity.', answer: true },
      multiple: { prompt: 'Which of these are used to soften or purify hard water?', options: ['Zeolite process', 'Ion exchange', 'Chlorination', 'Reverse osmosis'], right: [0, 1, 3] },
    },
    weDo: { title: 'Worked example — pH', prompt: 'What is the pH of a solution with [H⁺] = 10⁻³ mol/L?', accepted: ['3', '3.0', '3.00'] },
    youDo: { title: 'Assignment 1 — water softening', prompt: 'Describe the zeolite process of softening water, with its reactions, merits and limits.', file: true },
    extras: [
      {
        phase: 'YOU_DO',
        kind: 'ASSIGNMENT',
        content: 'COMBINED',
        title: 'Assignment 2 — pH with Python',
        instructions: 'A true / false question, then a one-line Python program. Run the tests before you hand it in.',
        node: 'Water and its Treatment',
        dueIn: 10,
        questions: [
          { type: 'TRUE_FALSE', prompt: 'A solution with pH 9 is basic.', answer: 'T', marks: 1 },
          {
            type: 'CODE',
            prompt: 'pH from concentration. Read the hydrogen-ion concentration [H⁺] in mol/L (for example 1e-7). Print pH = −log₁₀[H⁺] to 2 decimal places.\n\nExample: 0.01 → 2.00',
            marks: 3,
            config: { language: 'python', starter: 'import math\n\nh = float(input())\n', tests: TESTS.ph },
          },
        ],
      },
    ],
    handIns: 1,
  },
];

const step = (msg: string) => console.log(`• ${msg}`);
const days = (n: number) => new Date(clock.nowMs() + n * 86_400_000).toISOString();
const ids = (n: number) => 'abcdefghij'.slice(0, n).split('');

async function ctxFor(email: string): Promise<Ctx> {
  const u = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  const access = await loadAccess(u.collegeId!, u);
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'seed-lms-demo' } as Ctx;
}

async function seedCourse(admin: Ctx, d: Demo, structure: { degreeId: string; depts: Map<string, string>; batches: Map<string, string> }) {
  const collegeId = admin.collegeId;
  if (await prisma.lmsCourse.count({ where: { collegeId, code: d.code } })) return step(`${d.code} is there already — left as it is`);
  const batchId = structure.batches.get(d.batch);
  if (!batchId) return step(`${d.code}: no batch ${d.batch} — skipped`);
  const departmentId = d.dept ? structure.depts.get(d.dept) : null;
  if (d.dept && !departmentId) return step(`${d.code}: no department ${d.dept} — skipped`);

  // The course itself, as a draft until its work is in.
  const { id } = await courses.createCourse(
    admin,
    courses.courseInput.parse({ code: d.code, title: d.title, description: d.description, degreeId: structure.degreeId, departmentId, batchId, semester: d.semester, levelNames: d.levels ?? LEVELS, status: 'DRAFT' }),
  );

  // Outline: units, their topics, and subtopics under some topics.
  const unitIds: string[] = [];
  const topicIds: string[] = [];
  for (const [unit, topics] of d.units) {
    const u = await courses.addNode(admin, id, { parentId: null, title: unit, summary: null });
    unitIds.push(u.id);
    for (const t of topics) {
      const [title, subs] = typeof t === 'string' ? [t, []] : t;
      const n = await courses.addNode(admin, id, { parentId: u.id, title, summary: null });
      topicIds.push(n.id);
      if (subs.length) await courses.addNodes(admin, id, { parentId: n.id, titles: subs });
    }
  }
  const firstTopic = (await prisma.lmsOutlineNode.findFirst({ where: { courseId: id, parentId: unitIds[0] }, orderBy: { sortOrder: 'asc' }, select: { id: true } }))!.id;

  // I Do
  await content.addResource(admin, id, content.resourceInput.parse({ kind: 'NOTE', title: d.note.title, body: d.note.body, nodeId: firstTopic }));
  if (d.link) await content.addResource(admin, id, content.resourceInput.parse({ kind: 'LINK', title: d.link.title, url: d.link.url, nodeId: unitIds[0] }));

  // We Do — a worked example answered in class.
  const weDo = await content.addActivity(
    admin,
    id,
    content.activityInput.parse({ phase: 'WE_DO', kind: 'ASSIGNMENT', title: d.weDo.title, instructions: 'We work through this together in class — then write your own answer.', nodeId: firstTopic, answerText: true, answerFile: false }),
  );
  await content.addQuestion(admin, weDo.id, content.questionInput.parse({ type: 'SHORT', prompt: d.weDo.prompt, answer: d.weDo.accepted, marks: 2 }));

  // You Do — a quiz on Unit 1 (marked automatically) and an assignment on Unit 2.
  const quiz = await content.addActivity(
    admin,
    id,
    content.activityInput.parse({ phase: 'YOU_DO', kind: 'ASSESSMENT', title: `${(d.levels ?? LEVELS)[0]} I quiz — ${d.units[0]![0]}`, instructions: 'Three questions. You have two tries; your best one counts.', nodeId: unitIds[0], dueAt: days(7), attempts: 2, timeLimit: 15 }),
  );
  const q = d.quiz;
  const opts = (o: string[]) => o.map((text, i) => ({ id: ids(o.length)[i]!, text }));
  await content.addQuestion(admin, quiz.id, content.questionInput.parse({ type: 'SINGLE', prompt: q.single.prompt, options: opts(q.single.options), answer: ids(q.single.options.length)[q.single.right[0]!], marks: 2 }));
  await content.addQuestion(admin, quiz.id, content.questionInput.parse({ type: 'TRUE_FALSE', prompt: q.tf.prompt, answer: q.tf.answer ? 'T' : 'F', marks: 1 }));
  await content.addQuestion(admin, quiz.id, content.questionInput.parse({ type: 'MULTIPLE', prompt: q.multiple.prompt, options: opts(q.multiple.options), answer: q.multiple.right.map((r) => ids(q.multiple.options.length)[r]!), marks: 2 }));

  const assignment = await content.addActivity(
    admin,
    id,
    content.activityInput.parse({ phase: 'YOU_DO', kind: 'ASSIGNMENT', title: d.youDo.title, instructions: 'Answer in your own words. Late answers are taken, marked late.', nodeId: unitIds[1] ?? unitIds[0], dueAt: days(14), answerText: true, answerFile: d.youDo.file }),
  );
  await content.addQuestion(admin, assignment.id, content.questionInput.parse({ type: 'LONG', prompt: d.youDo.prompt, marks: 10 }));

  // More exercises: programs and combined ones, on their outline item.
  const extraIds: string[] = [];
  for (const x of d.extras ?? []) {
    const nodeId = (await prisma.lmsOutlineNode.findFirst({ where: { courseId: id, title: x.node }, select: { id: true } }))?.id ?? null;
    const made = await content.addActivity(
      admin,
      id,
      content.activityInput.parse({ phase: x.phase, kind: x.kind, content: x.content, title: x.title, instructions: x.instructions, nodeId, dueAt: x.dueIn ? days(x.dueIn) : null, attempts: x.attempts ?? 1, timeLimit: x.timeLimit ?? null, answerText: false, answerFile: false }),
    );
    for (const q of x.questions) await content.addQuestion(admin, made.id, content.questionInput.parse(q));
    extraIds.push(made.id);
  }
  for (const a of [weDo.id, quiz.id, assignment.id, ...extraIds]) await content.setActivityStatus(admin, a, 'PUBLISHED');

  // People: teachers one by one, students by batch (kept on the course as a bulk enrolment).
  for (const [email, role] of d.teachers) {
    const u = await prisma.user.findFirst({ where: { collegeId, email }, select: { id: true } });
    if (u) await enrol.addPeople(admin, id, { userIds: [u.id], role });
    else step(`  ${email} not found — no ${role.toLowerCase()} added`);
  }
  const bulk = await enrol.addBulk(admin, id, enrol.bulkInput.parse({ people: 'STUDENTS', role: 'STUDENT', degreeId: d.dept ? null : structure.degreeId, departmentId, batchId }));

  // Published now that its work is in (students aren't sent a notice per activity).
  await courses.setStatus(admin, id, 'PUBLISHED');

  // A few students hand in: the quiz (right, one wrong, two wrong) and — in some courses — the assignment.
  const students = await prisma.lmsEnrolment.findMany({ where: { courseId: id, role: 'STUDENT' }, select: { user: { select: { email: true } } }, orderBy: { user: { name: 'asc' } }, take: 3 });
  const questions = await prisma.lmsQuestion.findMany({ where: { activityId: quiz.id }, orderBy: { sortOrder: 'asc' }, select: { id: true, type: true, answer: true, options: true } });
  for (const [i, s] of students.entries()) {
    const ctx = await ctxFor(s.user.email);
    const answers: Record<string, string | string[]> = {};
    for (const [j, qq] of questions.entries()) {
      const wrong = j < i; // student 0 gets all right, 1 misses the first, 2 misses two
      const all = ((qq.options as Array<{ id: string }> | null) ?? []).map((o) => o.id);
      if (qq.type === 'MULTIPLE') answers[qq.id] = wrong ? all.slice(0, 1) : (qq.answer as string[]);
      else answers[qq.id] = wrong ? all.find((x) => x !== qq.answer)! : (qq.answer as string);
    }
    await work.submit(ctx, quiz.id, { answers, results: {}, text: null }, undefined);
    if (i < (d.handIns ?? 0)) {
      const aq = (await prisma.lmsQuestion.findFirst({ where: { activityId: assignment.id }, select: { id: true } }))!;
      await work.submit(ctx, assignment.id, { answers: { [aq.id]: `My answer to “${d.youDo.title}”: I worked through it step by step as shown in class, and checked the result at the end.` }, results: {}, text: null }, undefined);
    }
  }
  const nodes = await prisma.lmsOutlineNode.count({ where: { courseId: id } });
  step(`${d.code} · ${d.title} — ${nodes} outline items, ${3 + extraIds.length} exercises, ${bulk.added} students, ${d.teachers.length} staff, ${students.length} quiz hand-ins${d.handIns ? `, ${Math.min(d.handIns, students.length)} assignments to mark` : ''}`);
}

/** One senior professor a department coordinates its programme (role: Program Coordinator). */
const PROGRAM_COORDINATORS: Record<string, string> = {
  CSE: 'sundar.22@rvscollege.test',
  ECE: 'uma.29@rvscollege.test',
  EEE: 'muthu.37@rvscollege.test',
  MECH: 'murali.44@rvscollege.test',
  CIVIL: 'shanthi.51@rvscollege.test',
};
const COORDINATOR_ROLES = ['Program Coordinator', 'Course Coordinator'];

/**
 * Staff with college roles in their department's courses, as editors (outline and content; their roles already let them
 * follow the marks): the Program Coordinator, the HOD and anyone holding Course Coordinator.
 */
async function staffInCourses(admin: Ctx) {
  const collegeId = admin.collegeId;
  const actor = { collegeId, actorId: admin.userId, actorName: admin.user.name, source: 'web' as const };
  const pcs = await prisma.user.findMany({ where: { collegeId, email: { in: Object.values(PROGRAM_COORDINATORS) }, deletedAt: null }, select: { id: true } });
  const role = await prisma.role.findFirst({ where: { collegeId, name: { equals: 'Program Coordinator', mode: 'insensitive' } }, select: { id: true, userRoles: { select: { userId: true } } } });
  if (!role) {
    await createRole(
      collegeId,
      roleCreate.parse({ name: 'Program Coordinator', description: 'Coordinates a programme’s courses in their department: makes courses, enrols people, adds content and follows the marks.', templateKey: 'lms_coordinator', userIds: pcs.map((u) => u.id) }),
      actor,
    );
    step(`Program Coordinator role made (LMS Coordinator template, Department) and given to ${pcs.length} professors`);
  } else {
    const missing = pcs.map((u) => u.id).filter((id) => !role.userRoles.some((r) => r.userId === id));
    if (missing.length) await assignRole(collegeId, role.id, missing, actor);
    step(`Program Coordinator role there already${missing.length ? ` — given to ${missing.length} more` : ''}`);
  }

  const holders = await prisma.userRole.findMany({ where: { collegeId, role: { name: { in: COORDINATOR_ROLES } }, user: { deletedAt: null } }, select: { userId: true, user: { select: { departmentId: true } } } });
  const depts = await prisma.department.findMany({ where: { collegeId }, select: { id: true, code: true, hodId: true } });
  const list = await prisma.lmsCourse.findMany({ where: { collegeId, departmentId: { not: null }, status: { not: 'ARCHIVED' } }, select: { id: true, code: true, departmentId: true, enrolments: { select: { userId: true } } }, orderBy: { code: 'asc' } });
  for (const c of list) {
    const d = depts.find((x) => x.id === c.departmentId);
    const want = [...new Set([...(d?.hodId ? [d.hodId] : []), ...holders.filter((h) => h.user.departmentId === c.departmentId).map((h) => h.userId)])];
    const add = want.filter((id) => !c.enrolments.some((e) => e.userId === id));
    if (!add.length) continue;
    await enrol.addPeople(admin, c.id, { userIds: add, role: 'EDITOR' });
    step(`${c.code} (${d?.code}): HOD and coordinators — ${add.length} added as editors`);
  }
}

/** Students who joined a batch since: every bulk enrolment synced. */
async function syncAll(admin: Ctx) {
  const rules = await prisma.lmsEnrolRule.findMany({ where: { collegeId: admin.collegeId, course: { status: { not: 'ARCHIVED' } } }, select: { id: true, courseId: true } });
  let added = 0;
  for (const r of rules) added += (await enrol.syncRule(admin, r.courseId, r.id)).added;
  step(`Bulk enrolments synced — ${added} student${added === 1 ? '' : 's'} added`);
}

async function main() {
  await loadModules();
  const college = await prisma.college.findUniqueOrThrow({ where: { code: 'RC' }, select: { id: true, name: true } });
  const admin = await ctxFor(ADMIN);
  if (admin.collegeId !== college.id) throw new Error(`${ADMIN} isn't in ${college.name}`);
  for (const k of ['lms.courses.create', 'lms.enrol.create', 'lms.activities.create', 'lms.resources.create']) if (admin.access.perms.get(k) !== 'COLLEGE') throw new Error(`${ADMIN} needs ${k} for the whole college`);
  const degree = await prisma.degree.findFirstOrThrow({ where: { collegeId: college.id, shortName: { startsWith: 'B.E' } }, select: { id: true } });
  const depts = new Map((await prisma.department.findMany({ where: { collegeId: college.id, degreeId: degree.id }, select: { id: true, code: true } })).map((x) => [x.code, x.id]));
  const batches = new Map((await prisma.batch.findMany({ where: { collegeId: college.id, degreeId: degree.id }, select: { id: true, label: true } })).map((x) => [x.label, x.id]));
  step(`LMS demo courses for ${college.name}, made by ${admin.user.name}`);
  for (const d of DEMOS) {
    try {
      await seedCourse(admin, d, { degreeId: degree.id, depts, batches });
    } catch (e) {
      step(`${d.code}: ${(e as Error).message}`);
    }
  }
  await staffInCourses(admin);
  await syncAll(admin);
  const [n, students, staff] = await Promise.all([
    prisma.lmsCourse.count({ where: { collegeId: college.id } }),
    prisma.lmsEnrolment.findMany({ where: { collegeId: college.id, role: 'STUDENT' }, select: { userId: true }, distinct: ['userId'] }),
    prisma.lmsEnrolment.findMany({ where: { collegeId: college.id, role: { not: 'STUDENT' } }, select: { userId: true }, distinct: ['userId'] }),
  ]);
  step(`${college.name}: ${n} LMS courses · ${students.length} students and ${staff.length} staff enrolled`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
