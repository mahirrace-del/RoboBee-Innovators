/**
 * ============================================================================
 * ROBOBEE INNOVATORS — FRESH CURRICULUM PATHWAY CATALOG
 * ============================================================================
 * Strictly Member-Only • Pathway Architecture:
 *   Course Track -> Month Pathway -> Class Pathway -> View-Only Slide Deck + Slide Q&A
 *
 * Current Live Content:
 *   - Junior Explorers (Class 3–5): Month 1 & Month 2 (Classes 01–10, 186 high-res view-only slides)
 *   - Junior Explorers Months 3–4 & Little Makers / Senior Builders: Structured slots ready for upcoming drops
 */

export type CourseTrackId = "junior_explorers" | "little_makers" | "senior_builders";

export interface CurriculumClass {
  id: string;
  courseId: CourseTrackId;
  monthNumber: number;
  classNumber: number;
  classSlug: string; // e.g. 'class-01'
  code: string; // e.g. 'CLASS 01'
  title: string;
  shortTitle: string;
  subtitle: string;
  duration: string;
  status: "live" | "upcoming";
  isProjectDay?: boolean;
  slideCount: number;
  slideTitles: string[];
  topics: string[];
  hardware: string[];
  projectTitle: string;
  outcome: string;
}

export interface CurriculumMonth {
  id: string;
  courseId: CourseTrackId;
  monthNumber: number;
  label: string; // e.g. 'Month 1'
  phaseTag: string; // e.g. 'Phase 1'
  title: string;
  summary: string;
  milestoneProject: string;
  accentColor: string;
  status: "live" | "upcoming";
  classes: CurriculumClass[];
}

export interface CourseTrack {
  id: CourseTrackId;
  name: string;
  ageRange: string;
  gradeBand: string;
  totalClasses: number;
  durationLabel: string;
  tagline: string;
  accentColor: string;
  status: "live" | "upcoming";
  months: CurriculumMonth[];
}

export const CURRICULUM_COURSES: CourseTrack[] = [
  {
    id: "junior_explorers",
    name: "Junior Explorers",
    ageRange: "Ages 8–11",
    gradeBand: "Class 3 – Class 5",
    totalClasses: 20,
    durationLabel: "5 Months • 20 Weekly Classes",
    tagline:
      "Zero-assumed-knowledge pathway from your very first blinking LED to a 3D-printed autonomous robot — combining Tinkercad Visual Blocks with real Arduino Uno hardware.",
    accentColor: "#6B0F24",
    status: "live",
    months: [
      {
        id: "je-month-1",
        courseId: "junior_explorers",
        monthNumber: 1,
        label: "Month 1",
        phaseTag: "Phase 1 • Foundations",
        title: "Virtual-to-Real Circuits, Inputs, Sound & Arcade Games",
        summary:
          "Master Arduino Uno from absolute zero: digital outputs, breadboard power rails, 220Ω & 10kΩ resistors, pushbuttons, if/else decisions, piezo sound waves, and build your first 2-player game console.",
        milestoneProject: "2-Player Fast-Finger Reflex Arcade Game",
        accentColor: "#6B0F24",
        status: "live",
        classes: [
          {
            id: "je-m1-c01",
            courseId: "junior_explorers",
            monthNumber: 1,
            classNumber: 1,
            classSlug: "class-01",
            code: "CLASS 01",
            title: "Meet Arduino Uno & Your First Blinking Light",
            shortTitle: "Meet Arduino & First LED",
            subtitle: "Robot vs. Machine, Arduino Uno Pin Tour, Breadboard X-Ray, LED Polarity & 220Ω Resistor",
            duration: "120 min",
            status: "live",
            slideCount: 24,
            slideTitles: [
              "Cover: Meet Arduino & Your First Blinking Light",
              "Today's Mission & Your Hardware Tray",
              "What Is a Robot? (Robot vs. Normal Machine)",
              "The 3 Robot Superpowers: Sense → Decide → Act",
              "Meet Your Robot Brain: Inside the Arduino Uno R3",
              "Arduino Power & Digital Pins Tour (USB 5V, GND & Pin 13)",
              "Meet the LED: Long (+) Anode vs. Short (–) Cathode",
              "Why LEDs Need a 220Ω Resistor Bodyguard",
              "Breadboard X-Ray: How the Hidden Metal Clips Work",
              "The Complete Closed Circuit Loop",
              "Creating Your Free Tinkercad Circuits Account",
              "Tour of the Tinkercad Circuits Workspace",
              "Tinkercad Virtual Build: Placing Uno, Breadboard, LED & 220Ω",
              "Virtual Wiring: Pin 13 → LED → 220Ω → GND",
              "Visual Block Coding: Understanding Output & Control Blocks",
              "Building Your First Blink Program in Blocks",
              "Start Simulation & The 0Ω Burnout Experiment!",
              "Peeking at Real C++ Code & Downloading Your .ino File",
              "Real Hardware Lab: Physical Breadboard Wiring Map",
              "4-Point Partner Safety Check Before Plugging USB",
              "Uploading to Your Real Arduino Uno via Arduino IDE",
              "Make It Yours: 3 Blinking Challenges (Heartbeat & SOS!)",
              "Debug Detective: Fixing Common Class 01 Circuit Bugs",
              "Class 01 Exit Check & Preview of Class 02",
            ],
            topics: [
              "Robot vs. Machine (Sense → Decide → Act)",
              "Arduino Uno R3 Anatomy (USB 5V, GND, Digital Pin 13)",
              "LED Polarity (+ Long Leg / – Short Leg) & 220Ω Resistor",
              "400-Point Breadboard X-Ray & Tinkercad Blink Blocks",
            ],
            hardware: ["Arduino Uno R3", "USB Cable", "400-Pt Breadboard", "1× Red LED", "1× 220Ω Resistor", "2× Jumpers"],
            projectTitle: "Custom Robot Heartbeat Blinker",
            outcome: "Wire and upload your first real physical blinking LED circuit safely.",
          },
          {
            id: "je-m1-c02",
            courseId: "junior_explorers",
            monthNumber: 1,
            classNumber: 2,
            classSlug: "class-02",
            code: "CLASS 02",
            title: "Multi-LED Circuits, Common Ground & Street Traffic Signals",
            shortTitle: "Multi-LED Traffic Light",
            subtitle: "Independent Pins 13/12/11, Blue (–) Common Ground Bus Rail & Sequential State Timing",
            duration: "120 min",
            status: "live",
            slideCount: 18,
            slideTitles: [
              "Cover: Multi-LED Circuits & Street Traffic Signals",
              "Today's Mission & Your Hardware Tray",
              "How Does a City Traffic Light Keep Everyone Safe?",
              "Controlling 3 Independent Digital Pins (13, 12, 11)",
              "Unlocking the Breadboard Blue (–) Common Ground Rail",
              "The Golden Rule: 3 LEDs Need 3 Separate 220Ω Resistors",
              "Planning Your 3-Stage Traffic State Timeline",
              "Avoiding the Classic 'Traffic Crash' Sequential Code Bug",
              "Tinkercad Virtual Lab: Stepping Up from 1 LED to 3 LEDs",
              "Complete Color-Coded Virtual Wiring (Pins 13, 12, 11 + GND)",
              "Building Stage 1 (Red STOP) & The Fast Duplicate Trick",
              "The Complete 12-Block Traffic Light Program Explained",
              "Watch Your 3 States Cycle & Peek at Real C++ Code!",
              "Wire Your Real Tabletop Traffic Light on the Workbench",
              "4-Point Partner Safety Check & Uploading via USB",
              "Make It Yours: 3 Real-World Signal Upgrades",
              "Debug Detective: Solving Common Traffic Light Problems",
              "Class 02 Exit Check & What We Build Next Week!",
            ],
            topics: [
              "Independent Control of Digital Pins 13, 12 & 11",
              "Breadboard Blue (–) Common Ground Bus Rail",
              "Why 3 LEDs Need 3 Individual 220Ω Resistors",
              "Sequential State Timing (Zero Traffic Crash Logic)",
            ],
            hardware: ["Arduino Uno R3", "Breadboard", "Red, Yellow & Green LEDs", "3× 220Ω Resistors", "4× Jumpers"],
            projectTitle: "Tabletop 3-Color Municipal Traffic Tower",
            outcome: "Control multiple outputs independently sharing one clean Common Ground rail.",
          },
          {
            id: "je-m1-c03",
            courseId: "junior_explorers",
            monthNumber: 1,
            classNumber: 3,
            classSlug: "class-03",
            code: "CLASS 03",
            title: "Pushbuttons, Digital Inputs & Robot Decisions (if / else)",
            shortTitle: "Pushbuttons & if / else",
            subtitle: "Digital Pin 2 Input, 5V Red Bus Rail, 4-Leg Center Canyon Rule, 10kΩ Pull-Down & if / else",
            duration: "120 min",
            status: "live",
            slideCount: 18,
            slideTitles: [
              "Cover: Pushbuttons, Digital Inputs & if / else Decisions",
              "Today's Mission & Your Hardware Tray",
              "How Does a Crosswalk Button Stop Busy Traffic?",
              "Listening on Digital Pin 2 & Powering from the 5V Pin",
              "Unlocking BOTH Breadboard Highways: Red (+5V) & Blue (–)",
              "Inside a 4-Leg Pushbutton & The Center Canyon Rule",
              "Stopping 'Ghost Presses' with a 10kΩ Pull-Down Resistor",
              "How Robots Make Decisions: The if / else Flowchart",
              "Warm-Up: Wire Your First Pushbutton + 10kΩ + 1 Test LED",
              "Full Smart Crosswalk Virtual Wiring (Pin 2 + Pins 13, 12, 11)",
              "Meet 3 New Block Colors: Purple Input, Green Math & if / else",
              "The Complete Smart Crosswalk if / else Program Explained",
              "Test Both Button States & Peek at digitalRead(2) C++!",
              "Wire Your Real Pedestrian Crosswalk on the Workbench",
              "4-Point Partner Safety Check & Uploading via USB",
              "Make It Yours: 3 Smart Button Upgrades",
              "Debug Detective: Solving Pushbutton & if / else Bugs",
              "Class 03 Exit Check & What We Build Next Week!",
            ],
            topics: [
              "Digital Input Pin 2 vs. Analog A0–A5 & Skipping Pins 0/1",
              "Dual Power Rails (Red +5V & Blue – GND) & No-Short Rule",
              "4-Leg Tactile Pushbutton X-Ray & Center Canyon Rule",
              "10kΩ Pull-Down Resistor vs. Floating Pin + if / else Blocks",
            ],
            hardware: ["Arduino Uno R3", "1× Tactile Pushbutton", "1× 10kΩ Resistor", "3× LEDs + 3× 220Ω", "7× Jumpers"],
            projectTitle: "Smart Pedestrian Crosswalk Signal",
            outcome: "Complete the true Sense → Decide → Act robotics loop with zero ghost triggers.",
          },
          {
            id: "je-m1-c04",
            courseId: "junior_explorers",
            monthNumber: 1,
            classNumber: 4,
            classSlug: "class-04",
            code: "CLASS 04",
            title: "Sound Waves, Piezo Buzzers & Musical Arcade Tones",
            shortTitle: "Piezo Buzzers & Sound Hz",
            subtitle: "Active vs. Passive Buzzers, Sound Frequency in Hertz (Hz), Pin 8 Audio & repeat [X] times",
            duration: "120 min",
            status: "live",
            slideCount: 18,
            slideTitles: [
              "Cover: Sound Waves, Piezo Buzzers & Musical Tones",
              "Today's Mission & Your Hardware Tray",
              "How Do Doorbells, Ambulances & Arcades Make Sound?",
              "Giving Arduino a Voice on Digital Pin 8 (Zero Resistor Needed!)",
              "Understanding Frequency in Hertz (Hz) & Your Piano Chart",
              "Active vs. Passive Buzzer ('Flip It Over!' Test) & Polarity",
              "Stop Copy-Pasting! Meet the Orange 'repeat [X] times' Block",
              "How Frequency Patterns Create Mood: 3 Classic Sound Recipes",
              "Warm-Up: Wire Your First Piezo Buzzer on Digital Pin 8",
              "Full 2-Button Musical Doorbell & Siren Box Wiring",
              "Meet Your New Audio & Loop Blocks in Tinkercad",
              "Complete 2-Button Doorbell & Ambulance Siren Program",
              "Hear Both Sound Modes & Peek at tone() / noTone() C++!",
              "Wire Your Real Musical Doorbell & Siren on the Workbench",
              "4-Point Partner Safety Check & Uploading via USB",
              "Make It Yours: 3 Musical Robotics Challenges",
              "Debug Detective: Solving Piezo Buzzer & Sound Bugs",
              "Class 04 Exit Check & Next Week's Big Project Day!",
            ],
            topics: [
              "Sound Waves & Frequency in Hertz (Hz) + C4–C5 Piano Chart",
              "Active Buzzer (Black Seal) vs. Passive Buzzer (Green PCB)",
              "Counted Loops with Orange repeat [X] times Block",
              "2-Button Dual-Mode Audio + Flashing LED Synchronization",
            ],
            hardware: ["Passive Piezo Buzzer", "2× Pushbuttons + 2× 10kΩ", "Red & Green LEDs + 2× 220Ω", "10× Jumpers"],
            projectTitle: "2-Button Musical Doorbell & Flashing Ambulance Siren",
            outcome: "Synthesize custom melodies and repeating sirens on Digital Pin 8.",
          },
          {
            id: "je-m1-c05",
            courseId: "junior_explorers",
            monthNumber: 1,
            classNumber: 5,
            classSlug: "class-05",
            code: "CLASS 05",
            title: "Project Day 1: 2-Player Fast-Finger Reflex Arcade Game",
            shortTitle: "2-Player Reflex Arcade",
            subtitle: "Symmetric 3-Zone Breadboard Layout, Random Timers, repeat until (OR) & Winner Lockout",
            duration: "120 min",
            status: "live",
            isProjectDay: true,
            slideCount: 18,
            slideTitles: [
              "Cover: 2-Player Fast-Finger Reflex Arcade Game",
              "Today's Capstone Mission & Your Arcade Parts Tray",
              "How Do Arcade Games & Quiz Buzzers Judge Photo Finishes?",
              "Combining All 4 Classes: Your 6-Pin Arcade Console Map",
              "No Spaghetti Wiring! Designing a 3-Zone Symmetric Deck",
              "How Winner Lockout Logic Judges Photo Finishes Fairly",
              "Unlocking 'pick random [2] to [5]' & 'repeat until (OR)'",
              "RoboBee Best-of-5 Fast-Finger Championship Protocol",
              "Build Half First: Wire Player 1 (Top) & Center Judge (Middle)",
              "Mirror Zone 3: Complete 2-Player Reflex Arcade Wiring Map",
              "Assembling Your 4 Arcade Game Engine Blocks",
              "The Complete 2-Player Reflex Arcade Program Explained",
              "Verify All 3 Game States & Peek at while() / random() C++!",
              "Wire Your Real 2-Player Arcade Console on the Workbench",
              "4-Point Pre-Tournament Safety Check & USB Upload",
              "Upgrade Your Arcade: 3 Pro Game-Designer Mods",
              "Debug Detective: Fixing 2-Player Arcade Console Bugs",
              "Month 1 Mastery Check & Welcome to Month 2!",
            ],
            topics: [
              "3-Zone Symmetric Breadboard Systems Engineering",
              "Fair Winner Lockout Logic (if / else + 3s Freeze)",
              "pick random [2] to [5] & repeat until (OR) Race Loop",
              "Best-of-5 Classroom Reflex Championship Build & Play",
            ],
            hardware: ["Arduino Uno R3", "2× Pushbuttons + 2× 10kΩ", "3× LEDs + 3× 220Ω", "1× Piezo Buzzer", "12× Jumpers"],
            projectTitle: "2-Player Fast-Finger Reflex Arcade Console",
            outcome: "Integrate all Month 1 skills into a real playable 2-player hardware game.",
          },
        ],
      },
      {
        id: "je-month-2",
        courseId: "junior_explorers",
        monthNumber: 2,
        label: "Month 2",
        phaseTag: "Phase 2 • Analog & Sensors",
        title: "Analog Pins (A0–A5), PWM (~), Smart Sensors & Servos",
        summary:
          "Move beyond ON/OFF into smooth analog readings (0–1023), Serial Monitor live telemetry, PWM dimming, LDR night lights, Ultrasonic distance radar, SG90 servos, and the Touchless Smart Dustbin.",
        milestoneProject: "Touchless Ultrasonic Smart Dustbin",
        accentColor: "#1D4ED8",
        status: "live",
        classes: [
          {
            id: "je-m2-c06",
            courseId: "junior_explorers",
            monthNumber: 2,
            classNumber: 6,
            classSlug: "class-06",
            code: "CLASS 06",
            title: "Rotary Knobs (Potentiometer), Analog Pins A0–A5, Serial Monitor & PWM (~)",
            shortTitle: "Analog Knobs & PWM (~)",
            subtitle: "Smooth 0–1023 Analog Input, Live Serial Monitor & Squiggly PWM Brightness Dimming",
            duration: "120 min",
            status: "live",
            slideCount: 18,
            slideTitles: [
              "Analog Knobs, Serial Monitor & PWM (~) Dimming",
              "Today’s Mission & Your Hardware Tray",
              "Why Aren’t Volume Knobs & Lamp Dimmers Just ON/OFF?",
              "Unlocking Analog Pins (A0–A5) & Squiggly PWM (~) Pins!",
              "Stairs (0 or 1) vs. Smooth Ramp (0 to 1023)",
              "Inside a 3-Leg 10kΩ Potentiometer & Sliding Wiper",
              "How PWM (~) Pulses Fake Dimming + Green “map” Shrinker",
              "Seeing Inside Arduino’s Brain: Using the Serial Monitor",
              "Wire Your 10kΩ Potentiometer to A0 & Read Live Numbers",
              "Full Smooth Mood Dimmer Wiring (Analog A0 + PWM ~Pin 9)",
              "Meet 4 New Month 2 Blocks: Analog, Serial, map() & PWM",
              "The Complete Smooth Mood Dimmer Program Explained",
              "Watch Live 0–1023 Data & Peek at analogRead / analogWrite C++!",
              "Wire Your Real Rotary Mood Dimmer on the Workbench",
              "4-Point Partner Safety Check & Opening Serial Monitor",
              "Make It Yours: 3 Smooth Analog Control Upgrades",
              "Debug Detective: Solving Analog, Serial & PWM Bugs",
              "Class 06 Exit Check & What We Build Next Week!",
            ],
            topics: ["Analog Pins A0–A5 (0–1023)", "10kΩ Potentiometer Wiper", "Serial Monitor Telemetry", "PWM (~) Pins & map()"],
            hardware: ["10kΩ Potentiometer", "LED + 220Ω"],
            projectTitle: "Smooth Rotary Desk Lamp Dimmer",
            outcome: "Read smooth analog values and map them to PWM LED brightness.",
          },
          {
            id: "je-m2-c07",
            courseId: "junior_explorers",
            monthNumber: 2,
            classNumber: 7,
            classSlug: "class-07",
            code: "CLASS 07",
            title: "LDR Light Sensors, Voltage Dividers & Automatic Night Lamp",
            shortTitle: "LDR Smart Night Lamp",
            subtitle: "How LDR Photoresistors Sense Darkness, 10kΩ Voltage Divider & Threshold Calibration",
            duration: "120 min",
            status: "live",
            slideCount: 18,
            slideTitles: [
              "Light Sensors (LDR), Voltage Dividers & Smart Streetlights",
              "Today’s Mission & Your Hardware Tray",
              "How Do Streetlights Know Exactly When the Sun Sets?",
              "Meet the LDR: A Light-Powered Shape-Shifting Resistor!",
              "Why a 2-Leg LDR Needs a 10kΩ Partner (Voltage Divider!)",
              "Calibration Lab: Finding Your Room’s Magic Threshold!",
              "Less Than (<) vs. Greater Than (>): Night Mode vs. Sunrise Mode!",
              "Don’t Mix Them Up: 220Ω Bodyguard vs. 10kΩ Divider Partner!",
              "Wire Your LDR Voltage Divider to A0 & Test Virtual Sunlight",
              "Full Automatic Smart Streetlight Wiring (A0 + ~Pin 9)",
              "Snap Together Your 4 Smart Streetlight Blocks!",
              "The Complete Smart Streetlight Program Explained",
              "Slide Sun → Night & Peek at Real if (analogRead(A0) < 500) C++!",
              "Wire Your Real Automatic Streetlight on the Workbench",
              "4-Point Partner Safety Check & Cupped-Hand Calibration Test",
              "Make It Yours: 3 Smart Light Sensor Upgrades",
              "Debug Detective: Solving LDR, Voltage Divider & Threshold Bugs",
              "Class 07 Exit Check & What We Build Next Week!",
            ],
            topics: ["LDR Photoresistor Physics", "10kΩ Voltage Divider", "Serial Calibration", "Threshold (< / >) Logic"],
            hardware: ["LDR Photoresistor", "10kΩ Resistor", "LEDs"],
            projectTitle: "Automatic Smart Streetlight",
            outcome: "Calibrate room light thresholds to automate lighting.",
          },
          {
            id: "je-m2-c08",
            courseId: "junior_explorers",
            monthNumber: 2,
            classNumber: 8,
            classSlug: "class-08",
            code: "CLASS 08",
            title: "Ultrasonic Bat Vision (HC-SR04) & Car Parking Radar",
            shortTitle: "Ultrasonic Parking Radar",
            subtitle: "Echo Distance Measurement (cm), Trig/Echo Pins, Variables & Multi-Zone Alerts",
            duration: "120 min",
            status: "live",
            slideCount: 18,
            slideTitles: [
              "Bat Sonar Eyes: Ultrasonic Sensor & Variables",
              "Today’s Mission & Your Hardware Tray",
              "How Do Bats Fly in Pitch Darkness & Cars Sense Invisible Walls?",
              "Anatomy of HC-SR04: VCC, Trig (Mouth), Echo (Ear) & GND!",
              "How Bouncing Sound Echoes Measure Exact Centimeters!",
              "Meet Your First Variable (“distance”) & The 3 Parking Zones!",
              "How Nested if / else if / else Sorts 3 Zones Without Collisions!",
              "4 Secrets to Getting Rock-Solid Ultrasonic Readings on Your Desk!",
              "Wire Your 4-Pin HC-SR04 & Watch Live Centimeters!",
              "Full 3-Zone Car Reverse Parking Radar Wiring",
              "Create Variable “distance” & Snap the Ultrasonic Input Block!",
              "The Complete 3-Zone Car Parking Radar Program Explained",
              "Watch Live cm Data & Peek at Real int distance + else if C++!",
              "Wire Your Real 3-Zone Parking Radar on the Workbench",
              "4-Point Partner Safety Check & 30 cm Ruler Verification",
              "Make It Yours: 3 Ultrasonic Sonar Upgrades",
              "Debug Detective: Solving HC-SR04, Variable & Zone Bugs",
              "Class 08 Exit Check & What We Build Next Week!",
            ],
            topics: ["HC-SR04 VCC/Trig/Echo/GND", "Distance Variable (cm)", "Nested if / else if Zones", "Buzzer Radar"],
            hardware: ["HC-SR04 Ultrasonic Sensor", "Piezo Buzzer", "3× LEDs"],
            projectTitle: "3-Zone Car Parking Distance Radar",
            outcome: "Measure live physical distance in centimeters with sound + light alerts.",
          },
          {
            id: "je-m2-c09",
            courseId: "junior_explorers",
            monthNumber: 2,
            classNumber: 9,
            classSlug: "class-09",
            code: "CLASS 09",
            title: "SG90 Micro Servo Motors & Automated Toll Gate",
            shortTitle: "SG90 Servo Toll Gate",
            subtitle: "Precise 0°–180° Servo Angles, Brown/Red/Orange Wire Code & Mechanical Horn Safety",
            duration: "120 min",
            status: "live",
            slideCount: 18,
            slideTitles: [
              "Precision Robot Muscles: SG90 Micro Servo & Toll Plaza Gate",
              "Today’s Mission & Your Hardware Tray",
              "How Do Toll Plaza Gates & Robot Arms Stop at the Exact Degree?",
              "Spinning Toy DC Motor vs. Precision SG90 Micro Servo (X-Ray!)",
              "Memorize the 3 Servo Wires (Brown, Red, Orange) & Plug Trick!",
              "Mastering 0° → 90° → 180° & 3 Golden Servo Safety Rules!",
              "Picking Your White Servo Horn & Attaching the Toll Barrier Arm!",
              "USB Power Budget: Free Servo vs. Jammed Servo Overload!",
              "Wire Your SG90 Micro Servo to PWM ~Pin 6 & Test 0°–180°!",
              "Full Automated Toll Plaza Gate Wiring (Servo + Button + 3 LEDs)",
              "Meet the Blue “rotate servo” Block & Safe Start Sequence!",
              "The Complete Automated Toll Plaza Gate Program Explained",
              "Watch Your Virtual Gate Swing & Peek at #include <Servo.h> C++!",
              "Wire Your Real Automated Toll Plaza Gate on the Workbench",
              "4-Point Partner Safety Check & Live Toll Barrier Test",
              "Make It Yours: 3 Precision Servo Upgrades",
              "Debug Detective: Solving SG90 Servo, Horn & Power Bugs",
              "Class 09 Exit Check & Next Week’s BIG Project Day 2!",
            ],
            topics: ["Servo vs. DC Motor", "Brown/Red/Orange Wire Code", "0°–180° Angle Blocks", "Smooth Mechanical Timing"],
            hardware: ["SG90 Micro Servo", "Pushbutton", "LEDs"],
            projectTitle: "Automated Smart Parking Barrier",
            outcome: "Command precise mechanical angles with an SG90 servo motor.",
          },
          {
            id: "je-m2-c10",
            courseId: "junior_explorers",
            monthNumber: 2,
            classNumber: 10,
            classSlug: "class-10",
            code: "CLASS 10",
            title: "Project Day 2: Touchless Ultrasonic Smart Dustbin",
            shortTitle: "Touchless Smart Dustbin",
            subtitle: "Combining HC-SR04 + SG90 Servo + Non-Slam Hold Timer on a Real Bin Lid",
            duration: "120 min",
            status: "live",
            isProjectDay: true,
            slideCount: 18,
            slideTitles: [
              "Touchless Smart Dustbin & Auto Candy Gate!",
              "Today’s Build Schedule & Complete Project Kit",
              "Why Do Hospitals, Airports & Smart Schools Use Touchless Sensors?",
              "Complete Sense → Decide → Act Smart Dustbin Architecture",
              "How a Craft-Stick Push-Rod Turns 90° Servo Swing Into a Smooth Lid!",
              "Non-Slam 3-Second Hold Timer & Shared 5V Current Care!",
              "Choose Your Build: Touchless Smart Dustbin OR Auto Candy Gate!",
              "Why We Check “distance < 20 AND distance > 2” (No Ghost Opens!)",
              "Wire Your Complete Touchless Smart Dustbin in Tinkercad!",
              "Physical Smart Dustbin & Candy Gate Wiring Map",
              "Snap Together Your 4 Smart Dustbin Superpower Blocks!",
              "The Complete Touchless Smart Dustbin Program Explained",
              "Verify Your Virtual Bin & Peek at Complete Capstone C++!",
              "4-Step Physical Mini-Bin & Push-Rod Assembly Guide!",
              "4-Point Capstone Safety Check & Dry-Run Angle Test",
              "Make It Yours: 3 Pro Upgrades for Your Smart Dustbin",
              "Debug Detective: Solving Smart Dustbin Mechanical & Code Bugs",
              "Month 2 Mastery Check & Welcome to Month 3 (3D Printing!)",
            ],
            topics: ["Shared 5V Power Stability", "Lid Linkage Geometry", "Non-Slam 3s Hold Timer", "Live Lab Demo"],
            hardware: ["HC-SR04", "SG90 Servo", "LEDs", "Dustbin Chassis"],
            projectTitle: "Touchless Ultrasonic Smart Dustbin",
            outcome: "Build a working hands-free hygienic smart dustbin.",
          },
        ],
      },
      {
        id: "je-month-3",
        courseId: "junior_explorers",
        monthNumber: 3,
        label: "Month 3",
        phaseTag: "Phase 3 • 3D Printing & I2C",
        title: "Tinkercad 3D CAD, Lab 3D Printing, I2C LCD & DeskBuddy",
        summary:
          "Design custom millimeter-accurate 3D enclosures in Tinkercad 3D, print real PLA parts in the RoboBee Lab, wire a 16×2 I2C LCD display on A4/A5, and assemble your interactive 3D-printed DeskBuddy robot.",
        milestoneProject: "3D-Printed Interactive DeskBuddy Robot",
        accentColor: "#7C3AED",
        status: "upcoming",
        classes: [
          {
            id: "je-m3-c11",
            courseId: "junior_explorers",
            monthNumber: 3,
            classNumber: 11,
            classSlug: "class-11",
            code: "CLASS 11",
            title: "Tinkercad 3D Design Foundations & Millimeter CAD",
            shortTitle: "Tinkercad 3D Basics",
            subtitle: "Solids vs. Holes, Alignment, Grouping & Exporting Your First .STL Model",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["Millimeters (mm) Scale", "Solid vs. Hole Shapes", "Align & Group (Ctrl+G)", "Exporting .STL"],
            hardware: ["Tinkercad 3D", "Digital Caliper / Ruler"],
            projectTitle: "Custom Engraved RoboBee Keychain",
            outcome: "Model and export a print-ready 3D CAD file.",
          },
          {
            id: "je-m3-c12",
            courseId: "junior_explorers",
            monthNumber: 3,
            classNumber: 12,
            classSlug: "class-12",
            code: "CLASS 12",
            title: "Inside a 3D Printer & Custom Sensor Brackets (+0.4mm Rule)",
            shortTitle: "3D Printing & Brackets",
            subtitle: "FDM Layer Printing, PLA Safety & Designing Real Mounts for HC-SR04 & SG90",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["FDM PLA 3D Printing", "+0.4mm Clearance Rule", "Sensor Dimensions", "Custom Bracket CAD"],
            hardware: ["Lab 3D Printer", "PLA Filament", "HC-SR04 & SG90"],
            projectTitle: "Custom 3D-Printed Sensor Mount",
            outcome: "Design brackets that fit physical robotics parts accurately.",
          },
          {
            id: "je-m3-c13",
            courseId: "junior_explorers",
            monthNumber: 3,
            classNumber: 13,
            classSlug: "class-13",
            code: "CLASS 13",
            title: "16×2 I2C LCD Screen & Robot Emotions (Pins A4 & A5)",
            shortTitle: "16×2 I2C LCD Faces",
            subtitle: "I2C SDA (A4) / SCL (A5) Communication, Contrast Knob & Animated Text Faces",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["16×2 Grid Coordinates", "I2C SDA (A4) & SCL (A5)", "Contrast Potentiometer", "LCD Print Blocks"],
            hardware: ["16×2 I2C LCD Display", "4× Jumpers"],
            projectTitle: "Talking Robot Face Display",
            outcome: "Display live text, messages, and expressive robot faces over 2 I2C wires.",
          },
          {
            id: "je-m3-c14",
            courseId: "junior_explorers",
            monthNumber: 3,
            classNumber: 14,
            classSlug: "class-14",
            code: "CLASS 14",
            title: "Designing Your 3D-Printed DeskBuddy Robot Body",
            shortTitle: "DeskBuddy 3D Shell CAD",
            subtitle: "Hollowing 2.5mm Walls, Wire Tunnels, Servo Arm Slots & LCD Face Cutout",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["Wall Thickness (2–3mm)", "Cable Pass-Throughs", "Multi-Part Assembly Check", "Batch Lab Print Prep"],
            hardware: ["Tinkercad 3D", "Lab 3D Printer"],
            projectTitle: "DeskBuddy 3D Robot Enclosure",
            outcome: "Finalize a print-ready personalized robot shell.",
          },
          {
            id: "je-m3-c15",
            courseId: "junior_explorers",
            monthNumber: 3,
            classNumber: 15,
            classSlug: "class-15",
            code: "CLASS 15",
            title: "Project Day 3: Assembling Your 3D-Printed DeskBuddy!",
            shortTitle: "Printed DeskBuddy Build",
            subtitle: "Mounting LCD + HC-SR04 + SG90 Waving Arm Inside Your 3D-Printed Body",
            duration: "120 min",
            status: "upcoming",
            isProjectDay: true,
            slideCount: 0,
            slideTitles: [],
            topics: ["Enclosure Assembly", "Internal Wire Routing", "Interactive Greeting State", "Live DeskBuddy Demo"],
            hardware: ["3D-Printed Shell", "I2C LCD", "HC-SR04", "SG90 Servo"],
            projectTitle: "3D-Printed Interactive DeskBuddy",
            outcome: "Complete an interactive robot companion that waves and greets visitors.",
          },
        ],
      },
      {
        id: "je-month-4",
        courseId: "junior_explorers",
        monthNumber: 4,
        label: "Month 4–5",
        phaseTag: "Phase 4 • Mobile Robotics & Showcase",
        title: "Battery Power, L298N Motors, Autonomous Rover & Grand Showcase",
        summary:
          "Cut the USB cord! Power mobile robots with 18650 batteries, master L298N motor drivers, differential steering, ultrasonic obstacle avoidance, choose IR Line/Cliff Follower OR Bluetooth RC, and showcase your custom robot.",
        milestoneProject: "Custom 3D-Printed Autonomous / RC Rover Showcase",
        accentColor: "#15803D",
        status: "upcoming",
        classes: [
          {
            id: "je-m4-c16",
            courseId: "junior_explorers",
            monthNumber: 4,
            classNumber: 16,
            classSlug: "class-16",
            code: "CLASS 16",
            title: "Cutting the USB Cord: Batteries, L298N Motor Driver & DC Gear Motors",
            shortTitle: "L298N Motors & Battery",
            subtitle: "7.4V 18650 Power, VIN Pin, Why Motors Need L298N & Mandatory Common Ground",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["18650 Battery Pack & VIN", "L298N H-Bridge Pins", "Mandatory Common GND", "Forward/Reverse/Stop"],
            hardware: ["L298N Driver", "2× BO Gear Motors", "2× 18650 Pack"],
            projectTitle: "Powered Dual-Motor Bench Drive",
            outcome: "Safely power and control DC gear motors with an L298N driver.",
          },
          {
            id: "je-m4-c17",
            courseId: "junior_explorers",
            monthNumber: 4,
            classNumber: 17,
            classSlug: "class-17",
            code: "CLASS 17",
            title: "2WD Rover Chassis Assembly & Differential Steering (PWM Speed)",
            shortTitle: "2WD Chassis & Steering",
            subtitle: "Pivot Turns, ENA/ENB PWM Speed Balancing & Driving Straight on the Lab Floor",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["Differential Steering", "ENA/ENB PWM Speed (~5, ~6)", "Chassis Weight Balance", "Square-Path Sequence"],
            hardware: ["2WD Chassis", "Castor Wheel", "L298N + Motors"],
            projectTitle: "Programmable 2WD Floor Rover",
            outcome: "Build and steer a balanced 2-wheel-drive mobile robot.",
          },
          {
            id: "je-m4-c18",
            courseId: "junior_explorers",
            monthNumber: 4,
            classNumber: 18,
            classSlug: "class-18",
            code: "CLASS 18",
            title: "Autonomous Obstacle-Avoiding Rover (HC-SR04 Front Eyes)",
            shortTitle: "Obstacle-Avoiding Rover",
            subtitle: "Mounting Ultrasonic Radar & Coding Stop → Reverse → Turn → Resume Reflexes",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["Dual Battery Power Wiring", "Autonomous Avoidance Loop", "Safe Braking Distance", "Arena Maze Test"],
            hardware: ["2WD Rover", "HC-SR04", "3D Front Bracket"],
            projectTitle: "Autonomous Maze-Exploring Rover",
            outcome: "Navigate room obstacles autonomously without hitting walls.",
          },
          {
            id: "je-m4-c19",
            courseId: "junior_explorers",
            monthNumber: 4,
            classNumber: 19,
            classSlug: "class-19",
            code: "CLASS 19",
            title: "Student-Choice Track: IR Line/Cliff Follower OR Bluetooth RC Rover",
            shortTitle: "IR Follower OR Bluetooth RC",
            subtitle: "Pick Your Specialization: TCRT5000 IR Floor Vision OR HC-05 Wireless Phone Control",
            duration: "120 min",
            status: "upcoming",
            slideCount: 0,
            slideTitles: [],
            topics: ["Track A: TCRT5000 IR Line & Cliff", "Track B: HC-05 Bluetooth RC", "Dual-Mode Switching", "Track Tuning"],
            hardware: ["TCRT5000 IR Sensors OR HC-05 Bluetooth", "2WD Rover"],
            projectTitle: "Specialized Competition-Ready Rover",
            outcome: "Upgrade your rover with IR line-following or wireless phone control.",
          },
          {
            id: "je-m4-c20",
            courseId: "junior_explorers",
            monthNumber: 4,
            classNumber: 20,
            classSlug: "class-20",
            code: "CLASS 20",
            title: "Grand Showcase Day: Custom 3D-Printed Robot & C++ Curtain Peek!",
            shortTitle: "Grand Robot Showcase",
            subtitle: "Pre-Run Engineering Inspection, Real Arduino C++ Review & Junior Explorers Graduation",
            duration: "120 min",
            status: "upcoming",
            isProjectDay: true,
            slideCount: 0,
            slideTitles: [],
            topics: ["Final Hardware Inspection", "Blocks-to-C++ Graduation", "Live Parent & Mentor Demo", "Junior Explorer Certificate"],
            hardware: ["Complete Custom 3D-Printed Robot"],
            projectTitle: "Junior Explorers Capstone Showcase",
            outcome: "Present and demonstrate your custom-built robot on Showcase Day!",
          },
        ],
      },
    ],
  },
  {
    id: "little_makers",
    name: "Little Makers",
    ageRange: "Ages 6–7",
    gradeBand: "Class 1 – Class 2",
    totalClasses: 12,
    durationLabel: "3 Months • 12 Playful Labs",
    tagline:
      "Tactile, screen-light robotics adventures for youngest builders: safe battery circuits, cardboard automata, magnet sensors, and playful storytelling bots.",
    accentColor: "#D97706",
    status: "upcoming",
    months: [
      {
        id: "lm-month-1",
        courseId: "little_makers",
        monthNumber: 1,
        label: "Month 1",
        phaseTag: "Phase 1 • Spark & Glow",
        title: "Safe Circuits, Switches & Light-Up Art",
        summary: "Pathway ready — lessons and interactive view-only slides will be published here soon.",
        milestoneProject: "Light-Up Greeting Card & Mini Torch",
        accentColor: "#D97706",
        status: "upcoming",
        classes: [],
      },
      {
        id: "lm-month-2",
        courseId: "little_makers",
        monthNumber: 2,
        label: "Month 2",
        phaseTag: "Phase 2 • Wiggle & Move",
        title: "Motors, Vibration Bugs & Simple Machines",
        summary: "Pathway ready — lessons and view-only slides coming soon.",
        milestoneProject: "Vibro-Bristle Drawing Bot",
        accentColor: "#0EA5E9",
        status: "upcoming",
        classes: [],
      },
      {
        id: "lm-month-3",
        courseId: "little_makers",
        monthNumber: 3,
        label: "Month 3",
        phaseTag: "Phase 3 • Mini Inventors",
        title: "Cardboard Helper Robots & Family Showcase",
        summary: "Pathway ready — lessons and view-only slides coming soon.",
        milestoneProject: "My First Helper Bot Showcase",
        accentColor: "#15803D",
        status: "upcoming",
        classes: [],
      },
    ],
  },
  {
    id: "senior_builders",
    name: "Senior Builders",
    ageRange: "Ages 11–16",
    gradeBand: "Class 6 – Class 10",
    totalClasses: 38,
    durationLabel: "9.5 Months • 38 Engineering Classes",
    tagline:
      "Real C++ Arduino & ESP32 engineering: PID Line Followers, Robo Soccer & Mega Sumo competition machines, Wi-Fi IoT dashboards, Fusion/CAD, and national tournament readiness.",
    accentColor: "#1E3A8A",
    status: "upcoming",
    months: [
      {
        id: "sb-month-1",
        courseId: "senior_builders",
        monthNumber: 1,
        label: "Month 1",
        phaseTag: "Phase 1 • C++ & Circuits",
        title: "Arduino C++ Syntax, Schematics & Multi-Sensor Logic",
        summary: "Pathway ready — Senior Builders slides will be published right after Junior Explorers!",
        milestoneProject: "Multi-Mode Smart Security Controller",
        accentColor: "#1E3A8A",
        status: "upcoming",
        classes: [],
      },
      {
        id: "sb-month-2",
        courseId: "senior_builders",
        monthNumber: 2,
        label: "Month 2",
        phaseTag: "Phase 2 • Competition Bots",
        title: "High-Speed Line Follower (PID) & Mega Sumo Engineering",
        summary: "Pathway ready — content uploading soon.",
        milestoneProject: "PID Competition Line Follower",
        accentColor: "#B91C1C",
        status: "upcoming",
        classes: [],
      },
      {
        id: "sb-month-3",
        courseId: "senior_builders",
        monthNumber: 3,
        label: "Month 3",
        phaseTag: "Phase 3 • ESP32 IoT",
        title: "ESP32 Wi-Fi Telemetry, Cloud Dashboards & Smart Automation",
        summary: "Pathway ready — content uploading soon.",
        milestoneProject: "Cloud-Connected ESP32 Smart Lab Monitor",
        accentColor: "#0F766E",
        status: "upcoming",
        classes: [],
      },
    ],
  },
];

// ============================================================================
// HELPER QUERIES FOR PATHWAY UI & ADMIN PORTAL
// ============================================================================

export function getCourseTrack(courseId: string): CourseTrack | undefined {
  return CURRICULUM_COURSES.find((c) => c.id === courseId);
}

export function getAllClassesFlat(): CurriculumClass[] {
  return CURRICULUM_COURSES.flatMap((course) =>
    course.months.flatMap((month) => month.classes)
  );
}

export function getClassById(classId: string): CurriculumClass | undefined {
  return getAllClassesFlat().find((cls) => cls.id === classId);
}

export function getLiveClasses(): CurriculumClass[] {
  return getAllClassesFlat().filter((cls) => cls.status === "live" && cls.slideCount > 0);
}

// ============================================================================
// LIGHTWEIGHT ADAPTERS FOR ATTENDANCE / SCHEDULE / PORTAL RELATIONS
// (Keeps existing Attendance & Schedule modules 100% synced with the fresh curriculum)
// ============================================================================

export type CourseTier = CourseTrackId | "explorer" | "beginner" | "intermediate" | "advanced";

export interface RoboticsLesson {
  id: string;
  code: string;
  title: string;
  courseId: CourseTier;
  monthNumber: number;
  classNumber: number;
  promise: string;
  duration: string;
  durationMinutes: number;
  bom: Array<{ name: string; qty: number }>;
  physicalBuildPack: {
    parts: Array<{ name: string; qty: number }>;
    verifiedBoardAndModules: string[];
  };
  fieldGuideLinks: {
    readBeforeClass: string[];
  };
  classData: CurriculumClass;
}

export const COURSE_SPACES = CURRICULUM_COURSES.map((c) => ({
  id: c.id as CourseTier,
  title: c.name,
  subtitle: `${c.gradeBand} • ${c.ageRange}`,
  accent: c.accentColor,
}));

export const ALL_ROBOTICS_LESSONS: RoboticsLesson[] = getAllClassesFlat().map((cls) => {
  const parts = cls.hardware.map((item) => ({ name: item, qty: 1 }));
  return {
    id: cls.id,
    code: cls.code,
    title: cls.title,
    courseId: cls.courseId,
    monthNumber: cls.monthNumber,
    classNumber: cls.classNumber,
    promise: cls.outcome,
    duration: cls.duration,
    durationMinutes: 120,
    bom: parts,
    physicalBuildPack: { parts, verifiedBoardAndModules: cls.hardware },
    fieldGuideLinks: { readBeforeClass: [] },
    classData: cls,
  };
});

export function getLessonById(id: string): RoboticsLesson | undefined {
  return ALL_ROBOTICS_LESSONS.find((l) => l.id === id);
}
