import type { Quiz } from './course-seeding.ts';

/**
 * Five technical and vocational courses of the kind taught at Nigerian industrial training
 * institutes. Each has four modules of three lessons, and one quiz per module (objective,
 * then questions). Lesson text becomes a PDF per lesson; see seed-iti-courses.ts.
 */

/** [title, one-line description, key points] */
export type Lesson = [title: string, description: string, points: string[]];
export type Module = [title: string, description: string, lessons: Lesson[]];
export interface ItiCourse {
  code: string;
  title: string;
  summary: string;
  description: string;
  safety: string;
  modules: Module[];
  quizzes: Quiz[];
}

/** Where record-iti-videos puts a lesson's video, under the bucket's `imports` area. */
export const videoImportKey = (code: string, m: number, l: number) =>
  `iti-videos/${code}/${String(m + 1)}-${String(l + 1)}.webm`;

export const ITI_COURSES: ItiCourse[] = [
  {
    code: 'ELE-101',
    title: 'Electrical Installation and Maintenance',
    summary: 'Install, test and maintain domestic wiring safely, to the standards used in Nigeria.',
    description:
      'A foundation course for electrical installation work in homes and small premises in Nigeria. You will learn how the 230 V supply reaches a building, how to plan and wire lighting and socket circuits, how earthing and protective devices keep people safe, and how to find and fix common faults. Practical work must always be done under a qualified, licensed electrician.',
    safety:
      'Treat every conductor as live until you have proved it dead. Isolate, lock off and test with an approved voltage tester before touching any part of a circuit.',
    modules: [
      [
        'Electrical safety and basic principles',
        'How electricity behaves and how to work on it safely.',
        [
          [
            'Voltage, current, resistance and power',
            'The four quantities every electrician uses.',
            [
              'Voltage (V) is electrical pressure, current (A) is the flow of charge, and resistance (ohms) opposes that flow.',
              "Ohm's law links them: voltage = current x resistance.",
              'Power in watts = voltage x current. A 2,300 W kettle on 230 V draws about 10 A.',
              'Knowing the current a load draws tells you which cable and protective device to use.',
            ],
          ],
          [
            'The Nigerian supply system',
            'From the distribution company to the consumer unit.',
            [
              'Homes in Nigeria are supplied at 230 V single phase, 50 Hz. Three-phase supplies are 400 V between lines.',
              'The distribution company (DisCo) supplies the building up to the meter; the installation after the meter is the owner’s responsibility.',
              'NEMSA (Nigerian Electricity Management Services Agency) enforces technical standards and inspects and certifies electrical installations.',
              'Many buildings also run from generators or inverters, which must be connected through a changeover switch so they can never feed back into the grid.',
            ],
          ],
          [
            'Safe isolation',
            'The routine that prevents electric shock.',
            [
              'Identify the circuit, switch off and isolate it at the consumer unit or isolator.',
              'Lock off the isolator and attach a warning label so nobody can switch it back on.',
              'Prove your voltage tester on a known live source, test the circuit dead, then prove the tester again.',
              'Never rely on a switch being off, or on a neon screwdriver, as proof that a circuit is dead.',
            ],
          ],
        ],
      ],
      [
        'Cables, accessories and tools',
        'Choosing the right materials and using tools correctly.',
        [
          [
            'Cable types and sizes',
            'Matching cable to the load and the environment.',
            [
              'Common domestic sizes: 1.5 mm² for lighting, 2.5 mm² for socket circuits, 4 to 6 mm² for cookers, water heaters and large air conditioners.',
              'Single-core PVC cables run in conduit or trunking; twin-and-earth cable is clipped direct or run in walls.',
              'Undersized cable overheats and is a common cause of fires.',
              'Buy cables that meet the Standards Organisation of Nigeria (SON) requirements; fake cables with thin copper are a real hazard.',
            ],
          ],
          [
            'Conductor identification',
            'Knowing which conductor is which.',
            [
              'Current colours: brown for line, blue for neutral, green-and-yellow for the protective earth.',
              'Older installations may use red for line and black for neutral.',
              'Green-and-yellow must only ever be used for earth.',
              'Colours can be wrong in old or poor work: always test, never assume.',
            ],
          ],
          [
            'Hand tools and test instruments',
            'The basic kit and how to keep it safe.',
            [
              'Use insulated screwdrivers and pliers, wire strippers, a crimping tool and a spirit level.',
              'An approved two-pole voltage tester is used for proving dead.',
              'A multimeter measures voltage, current and resistance; an insulation resistance tester checks cables before energising.',
              'Inspect tools before use and replace any with damaged insulation.',
            ],
          ],
        ],
      ],
      [
        'Domestic wiring circuits',
        'Planning and wiring the circuits found in most homes.',
        [
          [
            'Lighting circuits',
            'One-way and two-way switching.',
            [
              'A switch must always break the line conductor, never the neutral.',
              'One-way switching controls a light from one place; two-way switching controls it from two places, such as the top and bottom of a staircase.',
              'Lighting circuits are usually protected by a 6 A or 10 A circuit breaker.',
              'Use a junction box or loop-in ceiling rose so every connection stays accessible.',
            ],
          ],
          [
            'Socket outlet circuits',
            'Radial circuits for general-purpose sockets.',
            [
              'A radial circuit runs from the consumer unit to each socket in turn and ends at the last one.',
              'Size the circuit breaker to protect the cable: commonly 16 A or 20 A for 2.5 mm² cable, depending on length and installation method.',
              'Heavy loads such as air conditioners and water heaters should have their own dedicated circuit.',
              'Mount sockets away from water sources and at a height that is easy to reach.',
            ],
          ],
          [
            'The consumer unit and protective devices',
            'How circuits are protected.',
            [
              'Circuit breakers (MCBs) protect cables from overload and short circuit.',
              'A residual current device (RCD) rated at 30 mA disconnects the supply quickly if current leaks to earth, protecting people from shock.',
              'Label every circuit in the consumer unit so it can be isolated quickly.',
              'Surge protection helps protect equipment from voltage spikes, which are common when supply is restored.',
            ],
          ],
        ],
      ],
      [
        'Earthing, testing and fault finding',
        'Making installations safe and keeping them working.',
        [
          [
            'Earthing and bonding',
            'Giving fault current a safe path.',
            [
              'Many Nigerian buildings use a TT earthing system, with an earth electrode (rod) driven into the ground.',
              'Every exposed metal part of equipment must be connected to the protective earth.',
              'Main bonding connects metal water and gas pipes to the main earthing terminal.',
              'Measure the earth electrode resistance; an RCD is essential on TT systems.',
            ],
          ],
          [
            'Inspection and testing before use',
            'Checks that must be done before switching on.',
            [
              'Inspect visually first: damaged cables, loose terminals, missing covers and correct labelling.',
              'Test continuity of protective conductors and ring or radial circuits.',
              'Test insulation resistance between conductors and to earth.',
              'Check polarity, then test the RCD trips within its rated time. Record every result on a certificate.',
            ],
          ],
          [
            'Common faults and how to find them',
            'A logical approach to fault finding.',
            [
              'Start by asking what changed, then check the simplest things first: supply, breakers and fuses.',
              'An RCD that trips often usually points to an earth leakage fault, such as water in an outdoor fitting.',
              'A breaker that trips at once on reset suggests a short circuit; one that trips after a while suggests overload.',
              'Isolate before you open anything, and repair the cause, not just the symptom.',
            ],
          ],
        ],
      ],
    ],
    quizzes: [
      [
        'Apply basic electrical principles and the safe isolation procedure.',
        [
          'Before working on a circuit you have switched off, you should:',
          'Lock it off, then prove it dead with an approved voltage tester',
          'Touch the conductors quickly to check',
          'Use a neon screwdriver as proof',
          'Wait five minutes',
        ],
        [
          'What is the standard single-phase supply voltage in Nigeria?',
          '230 V, 50 Hz',
          '110 V, 60 Hz',
          '400 V, 60 Hz',
          '12 V DC',
        ],
        ['A generator can be connected to a house wiring without a changeover switch.', false],
      ],
      [
        'Select cables, identify conductors and use tools correctly.',
        [
          'Which cable size is commonly used for domestic socket circuits?',
          '2.5 mm²',
          '0.5 mm²',
          '1.0 mm²',
          '25 mm²',
        ],
        [
          'In current wiring colours, the protective earth conductor is:',
          'Green-and-yellow',
          'Brown',
          'Blue',
          'Red',
        ],
        ['Cable colours in an old installation can be trusted without testing.', false],
      ],
      [
        'Plan and wire lighting and socket circuits with correct protection.',
        [
          'A light switch must break which conductor?',
          'The line conductor',
          'The neutral conductor',
          'The earth conductor',
          'Any of them',
        ],
        [
          'What is the main purpose of a 30 mA RCD?',
          'To protect people from electric shock by disconnecting earth leakage quickly',
          'To save electricity',
          'To increase the supply voltage',
          'To replace the earth connection',
        ],
        ['A large air conditioner should normally have its own dedicated circuit.', true],
      ],
      [
        'Earth, test and fault-find domestic installations.',
        [
          'A circuit breaker that trips immediately every time it is reset most likely indicates:',
          'A short circuit',
          'A loose light bulb',
          'Low battery in the meter',
          'Normal operation',
        ],
        [
          'Which test checks that cable insulation is in good condition?',
          'Insulation resistance test',
          'Polarity test',
          'Visual inspection only',
          'Voltage drop at the meter',
        ],
        ['On a TT earthing system, an RCD is essential.', true],
      ],
    ],
  },
  {
    code: 'SOL-102',
    title: 'Solar PV System Installation',
    summary:
      'Size, install and maintain off-grid and backup solar systems for Nigerian homes and businesses.',
    description:
      'Solar power is one of the fastest-growing trades in Nigeria, as homes and businesses look for reliable electricity alongside the grid and generators. This course covers how solar panels work, how to size a system from a load audit, how to choose panels, charge controllers, batteries and inverters, and how to install and maintain a system safely.',
    safety:
      'Solar panels produce voltage whenever light falls on them and cannot be switched off. Cover panels or work at night when connecting them, and treat batteries as a serious source of energy.',
    modules: [
      [
        'Solar energy fundamentals',
        'How sunlight becomes usable electricity.',
        [
          [
            'How photovoltaic cells work',
            'From sunlight to direct current.',
            [
              'A photovoltaic (PV) cell turns sunlight directly into direct current (DC) electricity.',
              'Cells are joined into panels (modules); panels are joined into arrays.',
              'Panel output is rated in watts peak (Wp) under standard test conditions; real output is usually lower.',
              'Heat, dust and shade all reduce output, so placement and cleaning matter.',
            ],
          ],
          [
            'The solar resource in Nigeria',
            'How much sun you can expect.',
            [
              'Most of Nigeria receives roughly 4 to 6 peak sun hours a day, depending on location and season.',
              'The north generally receives more sunshine than the coastal south, and the rainy season reduces output everywhere.',
              'Harmattan dust can noticeably cut output, so panels need cleaning more often in the dry season.',
              'Design for the worst month, not the best, if the system must work all year.',
            ],
          ],
          [
            'System types',
            'Off-grid, grid-tied and hybrid systems.',
            [
              'Off-grid systems use batteries and supply loads with no grid connection.',
              'Hybrid or backup systems charge batteries from both solar and the grid, and supply power when the grid fails.',
              'Grid-tied systems without batteries stop working when the grid is down.',
              'Most Nigerian homes and small businesses use hybrid inverter systems with batteries.',
            ],
          ],
        ],
      ],
      [
        'Load assessment and system sizing',
        'Working out what the customer needs.',
        [
          [
            'The load audit',
            'Listing appliances and daily energy use.',
            [
              'List every appliance, its power in watts and the hours it runs each day.',
              'Daily energy (Wh) = power (W) x hours of use. Add up all appliances.',
              'Note the largest loads that start at the same time; they decide the inverter size.',
              'Encourage efficient appliances first: LED bulbs and inverter fridges cut system cost.',
            ],
          ],
          [
            'Sizing the battery bank',
            'Storing enough energy for the night and cloudy days.',
            [
              'Battery capacity (Ah) = daily energy (Wh) x days of autonomy / (system voltage x usable depth of discharge).',
              'Lead-acid batteries should usually only be discharged to about 50 percent; lithium (LiFePO4) batteries can typically use 80 to 90 percent.',
              'Higher system voltages (24 V or 48 V) mean lower currents and thinner cables.',
              'Never mix old and new batteries, or different types, in one bank.',
            ],
          ],
          [
            'Sizing the panels and inverter',
            'Making the system balance.',
            [
              'Panel array (W) = daily energy (Wh) / peak sun hours / a derating factor of about 0.75 for losses.',
              'The inverter’s continuous rating must exceed the total load that runs at once, with margin for motor start-up surges.',
              'Fridges, pumps and air conditioners can draw several times their running power when starting.',
              'Choose a pure sine wave inverter for sensitive electronics and motors.',
            ],
          ],
        ],
      ],
      [
        'Components and installation',
        'Choosing parts and putting them together.',
        [
          [
            'Charge controllers',
            'Protecting batteries and getting the most from panels.',
            [
              'The charge controller manages battery charging and stops overcharging.',
              'MPPT controllers harvest more energy than PWM controllers, especially with higher panel voltages.',
              'Panels in series add their voltage; panels in parallel add their current.',
              'The array’s maximum open-circuit voltage must stay below the controller’s limit, including on cool mornings.',
            ],
          ],
          [
            'Mounting the panels',
            'Orientation, tilt and secure fixing.',
            [
              'Nigeria is north of the equator, so panels should face south.',
              'A tilt close to the site’s latitude works well; keep at least 10 to 15 degrees so rain can clean the panels.',
              'Avoid shade from trees, tanks and neighbouring buildings at all times of day.',
              'Fix mounting rails to the roof structure, seal all roof penetrations, and leave a gap under panels for cooling.',
            ],
          ],
          [
            'Wiring, protection and earthing',
            'Making the DC side safe.',
            [
              'Use solar DC cable sized for the current, with correct MC4 connectors.',
              'Fit fuses or DC breakers between the battery and inverter, and a DC isolator on the array.',
              'Battery cables carry very high currents: keep them short, correctly sized and tightly terminated.',
              'Earth panel frames and mounting structures, and fit surge protection on both DC and AC sides.',
            ],
          ],
        ],
      ],
      [
        'Commissioning, maintenance and troubleshooting',
        'Handing over a working system and keeping it running.',
        [
          [
            'Commissioning a new system',
            'Checks before handover.',
            [
              'Check polarity on every DC connection before closing any breaker.',
              'Measure panel string voltage and current and compare them with the expected values.',
              'Program the inverter and charge controller for the battery type and voltage.',
              'Explain safe operation to the customer and leave a written record of the system.',
            ],
          ],
          [
            'Routine maintenance',
            'Keeping output high.',
            [
              'Clean panels with clean water and a soft brush, early in the morning or evening when they are cool.',
              'Check connections for corrosion and looseness, and look for damaged cables.',
              'Keep batteries in a cool, ventilated place; heat shortens battery life.',
              'Record readings regularly so falling performance is noticed early.',
            ],
          ],
          [
            'Troubleshooting common problems',
            'Finding and fixing faults.',
            [
              'Low output: check for dirt, shade, loose connections and a failed string.',
              'Batteries going flat: check whether loads have grown beyond the design, or batteries have aged.',
              'Inverter shutting down: check for overload, low battery voltage or overheating.',
              'Isolate both the panels and the batteries before working on any part of the system.',
            ],
          ],
        ],
      ],
    ],
    quizzes: [
      [
        'Explain how PV systems work and describe the solar resource in Nigeria.',
        [
          'Solar panels produce which type of electricity?',
          'Direct current (DC)',
          'Alternating current (AC) at 50 Hz',
          'Three-phase AC',
          'Static electricity',
        ],
        [
          'Which system keeps supplying power during a grid outage?',
          'A hybrid system with batteries',
          'A grid-tied system without batteries',
          'A system with no inverter',
          'Any system, by default',
        ],
        ['Harmattan dust can reduce the output of solar panels.', true],
      ],
      [
        'Carry out a load audit and size batteries, panels and inverters.',
        [
          'A 100 W television used for 5 hours a day uses how much energy daily?',
          '500 Wh',
          '20 Wh',
          '105 Wh',
          '5,000 Wh',
        ],
        [
          'What mainly decides the inverter size?',
          'The total load running at the same time, including start-up surges',
          'The number of solar panels',
          'The length of the cables',
          'The colour of the roof',
        ],
        ['Old and new batteries can safely be mixed in one battery bank.', false],
      ],
      [
        'Select components and install panels, controllers and protection correctly.',
        [
          'In Nigeria, fixed solar panels should generally face:',
          'South',
          'North',
          'East only',
          'Straight up with no tilt',
        ],
        [
          'Connecting panels in series:',
          'Adds their voltages together',
          'Adds their currents together',
          'Halves the power',
          'Has no effect',
        ],
        ['An MPPT charge controller usually harvests more energy than a PWM controller.', true],
      ],
      [
        'Commission, maintain and troubleshoot solar systems safely.',
        [
          'The best time to clean solar panels is:',
          'Early morning or evening, when the panels are cool',
          'At midday, when they are hottest',
          'During a thunderstorm',
          'Never; dust does not matter',
        ],
        [
          'Before working on any part of a solar system, you should:',
          'Isolate both the panels and the batteries',
          'Switch off the TV',
          'Isolate only the inverter output',
          'Disconnect the earth',
        ],
        ['Batteries last longer when kept in a hot, enclosed space.', false],
      ],
    ],
  },
  {
    code: 'WLD-103',
    title: 'Welding and Fabrication',
    summary:
      'Weld and fabricate steel safely using arc and gas processes, from joint preparation to inspection.',
    description:
      'Welders and fabricators are in demand across Nigeria, in construction, oil and gas, agriculture and manufacturing. This course introduces safe workshop practice, shielded metal arc (stick) welding, oxy-acetylene cutting and welding, and the basics of fabrication, measurement and weld inspection.',
    safety:
      'Always wear a welding helmet with the correct filter shade, leather gloves and fire-resistant clothing. Weld only in a ventilated area, with a fire extinguisher nearby and flammable materials removed.',
    modules: [
      [
        'Workshop safety and welding hazards',
        'Protecting yourself and others.',
        [
          [
            'Personal protective equipment',
            'What to wear and why.',
            [
              'A welding helmet with the correct filter shade protects your eyes from arc flash; shade 10 to 13 is typical for stick welding.',
              'Wear leather gloves, a leather apron or fire-resistant jacket, and safety boots.',
              'Never wear synthetic clothing, which melts onto the skin, or clothes soaked in oil.',
              'Use screens to protect people nearby from arc flash.',
            ],
          ],
          [
            'Fumes, fire and electric shock',
            'The main hazards of welding.',
            [
              'Welding fumes are harmful: work with ventilation or extraction and keep your head out of the plume.',
              'Remove flammable materials, or cover them, and keep a fire extinguisher at hand. Watch the area after welding for smouldering fires.',
              'Never weld on containers that held fuel or chemicals unless they have been properly cleaned and made safe.',
              'Keep cables, holders and gloves dry and in good condition to avoid electric shock.',
            ],
          ],
          [
            'Gas cylinder safety',
            'Handling oxygen and acetylene safely.',
            [
              'Store and use cylinders upright, chained or secured so they cannot fall.',
              'Keep oxygen away from oil and grease: the combination can ignite violently.',
              'Fit flashback arrestors to the torch and regulators.',
              'Close cylinder valves when work is finished, and check for leaks with soapy water, never a flame.',
            ],
          ],
        ],
      ],
      [
        'Shielded metal arc welding (SMAW)',
        'Stick welding, the most common process in Nigerian workshops.',
        [
          [
            'Equipment and set-up',
            'Power source, cables and electrode holder.',
            [
              'SMAW uses a consumable electrode coated in flux, which protects the weld pool as it burns.',
              'The machine may be a transformer, rectifier or inverter; set the current to suit the electrode size and position.',
              'Attach the work (earth) clamp firmly to clean metal close to the joint.',
              'Check all cables and connections before striking an arc.',
            ],
          ],
          [
            'Electrodes',
            'Choosing and storing them.',
            [
              'E6013 is an easy general-purpose electrode for mild steel.',
              'E7018 is a low-hydrogen electrode for stronger structural welds; it must be kept dry, often in a heated oven.',
              'Damp electrodes cause porosity and cracking.',
              'Larger electrode diameters need higher current.',
            ],
          ],
          [
            'Striking the arc and running a bead',
            'Basic technique.',
            [
              'Strike the arc with a scratching or tapping motion, then hold a short arc length, about the electrode diameter.',
              'Keep a steady travel speed and an electrode angle of about 10 to 20 degrees in the direction of travel.',
              'Too long an arc gives spatter and a weak weld; too fast a travel speed gives a narrow, thin bead.',
              'Chip off the slag and wire-brush between runs.',
            ],
          ],
        ],
      ],
      [
        'Oxy-acetylene and cutting',
        'Gas welding, brazing and flame cutting.',
        [
          [
            'Setting up the equipment',
            'Regulators, hoses and torch.',
            [
              'Oxygen hoses are usually blue or green; acetylene hoses are red.',
              'Never use acetylene above about 1 bar (15 psi): it becomes unstable at higher pressure.',
              'Open cylinder valves slowly, and purge each hose before lighting.',
              'Light the acetylene first, then add oxygen to adjust the flame.',
            ],
          ],
          [
            'Flame types',
            'Neutral, carburising and oxidising flames.',
            [
              'A neutral flame has equal oxygen and acetylene and is used for most welding of steel.',
              'A carburising flame has excess acetylene and a feathery inner cone.',
              'An oxidising flame has excess oxygen and a short, sharp inner cone; it is used for some brazing.',
              'Shut down by closing the acetylene first, then the oxygen.',
            ],
          ],
          [
            'Flame cutting steel',
            'Cutting mild steel with oxygen.',
            [
              'Preheat the steel to red heat, then press the cutting oxygen lever to burn through the metal.',
              'Keep the torch at a steady speed and distance for a clean cut.',
              'Flame cutting works on mild and low-alloy steel, not on stainless steel or aluminium.',
              'Protect the floor and people nearby from sparks and molten slag.',
            ],
          ],
        ],
      ],
      [
        'Fabrication, joints and inspection',
        'Turning drawings into sound welded work.',
        [
          [
            'Reading drawings and measuring',
            'Getting dimensions right.',
            [
              'Working drawings show dimensions, materials and weld symbols.',
              'Measure twice and mark out with a scriber, square and measuring tape.',
              'Allow for the width of cuts and for distortion when planning.',
              'Check work against the drawing at each stage, not only at the end.',
            ],
          ],
          [
            'Joint types and preparation',
            'Preparing metal for strong welds.',
            [
              'The five basic joints are butt, lap, tee, corner and edge.',
              'Thicker plates need edge preparation, such as a V bevel, so the weld penetrates fully.',
              'Clean off rust, paint, oil and mill scale before welding.',
              'Tack weld parts in place and check alignment before the final welds.',
            ],
          ],
          [
            'Weld defects and inspection',
            'Recognising and preventing faults.',
            [
              'Common defects include porosity, undercut, slag inclusions, lack of fusion and cracks.',
              'Porosity often comes from damp electrodes, dirty metal or too long an arc.',
              'Inspect visually for size, shape and surface defects; important welds may need further testing.',
              'Grind out defects and re-weld rather than covering them up.',
            ],
          ],
        ],
      ],
    ],
    quizzes: [
      [
        'Work safely in a welding workshop and handle gas cylinders correctly.',
        [
          'Which clothing is safest for welding?',
          'Fire-resistant or leather clothing',
          'Synthetic clothing',
          'Oil-soaked overalls',
          'Short sleeves',
        ],
        [
          'Leaks on gas cylinders and fittings should be checked with:',
          'Soapy water',
          'A lit match',
          'A lighter',
          'Oil',
        ],
        ['Oxygen fittings should be kept free of oil and grease.', true],
      ],
      [
        'Set up SMAW equipment and run sound weld beads.',
        [
          'Which electrode must be kept dry, often in a heated oven?',
          'E7018 low-hydrogen',
          'Any electrode, it never matters',
          'Only electrodes for aluminium',
          'Tungsten electrodes',
        ],
        [
          'Too long an arc usually causes:',
          'Spatter and a weak weld',
          'A stronger weld',
          'Less heat and no spatter',
          'No change',
        ],
        ['The work clamp should be attached to clean metal close to the joint.', true],
      ],
      [
        'Set up oxy-acetylene equipment and cut steel safely.',
        [
          'Acetylene should never be used above about:',
          '1 bar (15 psi)',
          '10 bar',
          '50 bar',
          '200 bar',
        ],
        [
          'Which flame is used for most welding of steel?',
          'Neutral',
          'Oxidising',
          'Carburising',
          'Any flame',
        ],
        ['Oxy-acetylene flame cutting works well on stainless steel.', false],
      ],
      [
        'Prepare joints, fabricate to drawings and recognise weld defects.',
        [
          'Which is one of the five basic weld joints?',
          'Tee joint',
          'Round joint',
          'Spiral joint',
          'Cross-thread joint',
        ],
        [
          'Porosity in a weld is often caused by:',
          'Damp electrodes or dirty metal',
          'Clean, dry metal',
          'Correct arc length',
          'Wearing gloves',
        ],
        [
          'Thick plates often need edge preparation, such as a V bevel, for full penetration.',
          true,
        ],
      ],
    ],
  },
  {
    code: 'PLB-104',
    title: 'Plumbing and Pipe Fitting',
    summary:
      'Install and maintain water supply, drainage and sanitary fittings for Nigerian buildings.',
    description:
      'Plumbers keep buildings supplied with clean water and remove waste safely. In Nigeria that often means boreholes, pumps and overhead tanks as well as public mains. This course covers pipe materials and joints, cold and hot water systems, drainage and sanitation including septic tanks, and the installation and repair of fixtures.',
    safety:
      'Wear gloves and eye protection when cutting pipe and working with drainage. Take care when working at height on tank stands, and never enter a septic tank or manhole: the gases inside can kill.',
    modules: [
      [
        'Plumbing materials and tools',
        'Pipes, fittings and the tools to join them.',
        [
          [
            'Pipe materials',
            'Choosing the right pipe for the job.',
            [
              'PVC (uPVC) pipe is widely used for cold water and for waste and soil drainage.',
              'PPR (polypropylene) pipe is used for hot and cold water and is joined by heat fusion.',
              'Galvanised steel pipe is found in older buildings and corrodes over time.',
              'Copper pipe is durable and used for hot water but is expensive and attractive to thieves.',
            ],
          ],
          [
            'Joints and fittings',
            'Connecting pipes that do not leak.',
            [
              'PVC is joined with solvent cement: cut square, deburr, clean, apply cement and push fully home.',
              'PPR is joined with a fusion machine that heats pipe and fitting together, at around 260 °C.',
              'Threaded joints need PTFE tape or a suitable sealant, wrapped in the direction of the thread.',
              'Use the correct fittings (elbows, tees, reducers, unions) rather than forcing pipes to bend.',
            ],
          ],
          [
            'Tools of the trade',
            'Measuring, cutting and joining.',
            [
              'A measuring tape, spirit level and marker are used to set out runs accurately.',
              'Pipe cutters, hacksaws and a deburring tool give clean, square cuts.',
              'Pipe wrenches and adjustable spanners tighten threaded fittings.',
              'A pressure test pump checks new pipework for leaks.',
            ],
          ],
        ],
      ],
      [
        'Cold water supply systems',
        'Getting clean water to every outlet.',
        [
          [
            'Water sources',
            'Mains, boreholes and wells.',
            [
              'Water may come from a public mains supply, a borehole or a well.',
              'Borehole water should be tested and may need treatment or filtration before drinking.',
              'Keep sources well away from septic tanks and soakaways to avoid contamination.',
              'Fit a stop valve where the supply enters the building, so it can be shut off quickly.',
            ],
          ],
          [
            'Pumps and overhead tanks',
            'The usual arrangement in Nigerian buildings.',
            [
              'A surface or submersible pump lifts water to a storage tank on a stand or roof.',
              'Water then flows to outlets by gravity; every 10 metres of height gives about 1 bar of pressure.',
              'A float switch can control the pump automatically, preventing overflow and dry running.',
              'Tanks need tight-fitting lids, an overflow, and regular cleaning to keep water safe.',
            ],
          ],
          [
            'Pipe sizing and layout',
            'Delivering enough flow to every outlet.',
            [
              'Larger pipes are needed for long runs and for supplying several outlets at once.',
              'Keep pipe runs as short and straight as possible to reduce pressure loss.',
              'Support pipes with clips at regular intervals so they do not sag.',
              'Fit isolation valves to each fixture so it can be repaired without shutting off the whole building.',
            ],
          ],
        ],
      ],
      [
        'Drainage and sanitation',
        'Removing waste safely.',
        [
          [
            'Traps and vents',
            'Keeping sewer gases out of the building.',
            [
              'Every fixture needs a trap: a bend that holds a water seal against foul air.',
              'Vent pipes let air into the drainage system so water seals are not sucked out.',
              'A gurgling sink or a bad smell often means a trap is losing its seal.',
              'Never connect a fixture without a trap.',
            ],
          ],
          [
            'Drain falls and layout',
            'Letting gravity do the work.',
            [
              'Drains must have a steady fall; around 1 in 40 to 1 in 80 is common for a 100 mm drain.',
              'Too little fall leads to blockages; too much can leave solids behind as water runs ahead.',
              'Provide access points (rodding eyes, inspection chambers) at changes of direction.',
              'Separate rainwater from foul drainage where possible.',
            ],
          ],
          [
            'Septic tanks and soakaways',
            'On-site treatment, common in Nigeria.',
            [
              'A septic tank separates solids from liquid waste and lets bacteria break them down.',
              'Liquid flows on to a soakaway, which lets it drain into the ground.',
              'Site septic tanks and soakaways well away from wells and boreholes.',
              'Tanks need desludging regularly, and nobody should ever enter one: the gases inside can kill.',
            ],
          ],
        ],
      ],
      [
        'Fixtures, testing and maintenance',
        'Finishing, testing and keeping systems working.',
        [
          [
            'Installing sanitary fixtures',
            'WCs, basins, sinks and showers.',
            [
              'Fix sanitary ware level and secure, on a firm base or wall.',
              'Seal around fixtures with sanitary silicone to stop water getting behind them.',
              'Connect each fixture to the drain with the correct trap and a watertight joint.',
              'Check the WC cistern fills, flushes and stops correctly.',
            ],
          ],
          [
            'Testing new work',
            'Finding leaks before walls are closed.',
            [
              'Pressure test new supply pipework before covering it, and check for any drop in pressure.',
              'Test drains with water or air to confirm they do not leak.',
              'Check every joint visually while the system is under test.',
              'Record the test results and hand them to the client.',
            ],
          ],
          [
            'Common repairs',
            'Leaks, drips and blockages.',
            [
              'A dripping tap usually needs a new washer or cartridge.',
              'A running WC usually means a faulty float valve or flush valve seal.',
              'Clear blockages with a plunger or drain rods before using chemicals.',
              'Shut off and drain the supply before opening any pipework.',
            ],
          ],
        ],
      ],
    ],
    quizzes: [
      [
        'Choose suitable pipe materials and make sound joints.',
        [
          'Which pipe is joined by heat fusion?',
          'PPR',
          'PVC with solvent cement',
          'Galvanised steel',
          'Clay pipe',
        ],
        [
          'PTFE tape is used on:',
          'Threaded joints',
          'Solvent-welded PVC joints',
          'Heat-fused PPR joints',
          'Concrete',
        ],
        ['PVC pipe should be cut square and deburred before solvent cementing.', true],
      ],
      [
        'Design and install cold water supply systems with pumps and tanks.',
        [
          'Roughly how much water pressure does 10 metres of height give?',
          'About 1 bar',
          'About 10 bar',
          'About 0.01 bar',
          'No pressure at all',
        ],
        [
          'What is the purpose of a float switch on a pumped tank system?',
          'To control the pump automatically and prevent overflow',
          'To heat the water',
          'To filter the water',
          'To increase pipe size',
        ],
        ['A borehole can safely be sited right next to a soakaway.', false],
      ],
      [
        'Install drainage with traps, vents and correct falls.',
        [
          'What does a trap under a sink do?',
          'Holds a water seal that keeps sewer gases out',
          'Increases water pressure',
          'Filters drinking water',
          'Heats the waste water',
        ],
        [
          'A common fall for a 100 mm drain is around:',
          '1 in 40 to 1 in 80',
          '1 in 1',
          'No fall needed',
          '1 in 1,000',
        ],
        ['It is safe to enter a septic tank briefly without special equipment.', false],
      ],
      [
        'Install fixtures, test new work and carry out common repairs.',
        [
          'A dripping tap usually needs:',
          'A new washer or cartridge',
          'A new water tank',
          'A bigger pump',
          'A new drain',
        ],
        [
          'New supply pipework should be pressure tested:',
          'Before it is covered or plastered over',
          'Only after it leaks',
          'Never',
          'Ten years after installation',
        ],
        ['You should shut off and drain the supply before opening pipework.', true],
      ],
    ],
  },
  {
    code: 'AUT-105',
    title: 'Motor Vehicle Mechanic Works',
    summary:
      'Service and repair cars safely: engines, fuel, cooling, brakes and vehicle electrics.',
    description:
      'Nigeria has a large and ageing vehicle fleet, and skilled mechanics are needed in every town. This course covers safe workshop practice, how petrol and diesel engines work, the fuel, cooling and lubrication systems, brakes and suspension, and vehicle electrical systems and diagnosis.',
    safety:
      'Never work under a vehicle supported only by a jack: always use axle stands on firm ground and chock the wheels. Let engines cool before opening the cooling system, and disconnect the battery before electrical work.',
    modules: [
      [
        'Workshop safety and tools',
        'Working safely around vehicles.',
        [
          [
            'Lifting and supporting vehicles',
            'Preventing crushing injuries.',
            [
              'Use a jack only to lift a vehicle; support it on axle stands before going underneath.',
              'Work on firm, level ground and chock the wheels that stay on the ground.',
              'Use the manufacturer’s lifting points to avoid damaging the body.',
              'Never start an engine while someone is under the vehicle.',
            ],
          ],
          [
            'Workshop hazards',
            'Fuel, fumes and moving parts.',
            [
              'Petrol (PMS) vapour is highly flammable: no smoking or naked flames near fuel work.',
              'Run engines only in well-ventilated areas; exhaust fumes contain deadly carbon monoxide.',
              'Keep hands, hair and loose clothing away from fans and belts when the engine runs.',
              'Dispose of used oil, coolant and batteries responsibly, not into drains or soil.',
            ],
          ],
          [
            'Hand tools and torque',
            'Using the right tool correctly.',
            [
              'Use correctly sized spanners and sockets to avoid rounding off nuts and bolts.',
              'A torque wrench tightens critical fasteners, such as wheel nuts and cylinder heads, to the specified value.',
              'Keep tools clean and organised so nothing is left in the engine bay.',
              'Use the service manual for specifications rather than guessing.',
            ],
          ],
        ],
      ],
      [
        'Engine fundamentals',
        'How petrol and diesel engines work.',
        [
          [
            'The four-stroke cycle',
            'Intake, compression, power and exhaust.',
            [
              'Intake: the piston moves down and draws in air (and fuel in many petrol engines).',
              'Compression: the piston moves up and compresses the charge.',
              'Power: the mixture burns and forces the piston down, turning the crankshaft.',
              'Exhaust: the piston moves up and pushes the burnt gases out.',
            ],
          ],
          [
            'Petrol and diesel engines',
            'Spark ignition and compression ignition.',
            [
              'Petrol (PMS) engines use spark plugs to ignite the fuel-air mixture.',
              'Diesel (AGO) engines compress air until it is hot enough to ignite the injected fuel, with no spark plugs.',
              'Diesel engines have higher compression ratios and are common in trucks, buses and generators.',
              'Putting the wrong fuel in a vehicle can cause serious damage: drain the tank before starting.',
            ],
          ],
          [
            'Lubrication',
            'Protecting moving parts.',
            [
              'Engine oil reduces friction and wear, helps cool the engine and carries away dirt.',
              'Check the oil level with the dipstick on level ground, with the engine stopped.',
              'Change oil and filter at the intervals in the service schedule; hot, dusty conditions may need shorter intervals.',
              'An oil pressure warning light means stop the engine at once.',
            ],
          ],
        ],
      ],
      [
        'Fuel, cooling and braking systems',
        'Systems every mechanic services.',
        [
          [
            'Fuel systems',
            'Delivering clean fuel to the engine.',
            [
              'Modern petrol engines use electronic fuel injection controlled by the engine computer (ECU).',
              'Fuel filters trap dirt and water; contaminated or adulterated fuel can block filters and injectors.',
              'Relieve fuel pressure before disconnecting fuel lines.',
              'Leaking fuel is a fire hazard: repair leaks before running the engine.',
            ],
          ],
          [
            'Cooling systems',
            'Keeping the engine at the right temperature.',
            [
              'The water pump circulates coolant through the engine and radiator; the thermostat controls temperature.',
              'Use the correct coolant mixture, not plain water, to prevent corrosion and overheating.',
              'Never open the radiator cap on a hot engine: scalding coolant can spray out.',
              'Overheating can come from low coolant, a stuck thermostat, a failed fan or a blocked radiator.',
            ],
          ],
          [
            'Brakes',
            'The most important safety system.',
            [
              'Most cars use hydraulic brakes, with discs at the front and discs or drums at the rear.',
              'Brake fluid absorbs moisture over time and must be replaced at the specified interval.',
              'Worn pads and shoes reduce braking and can damage discs and drums.',
              'After any brake work, bleed air out of the system and test the brakes before returning the car.',
            ],
          ],
        ],
      ],
      [
        'Vehicle electrics and diagnosis',
        'Batteries, charging, starting and fault codes.',
        [
          [
            'Battery and charging system',
            'Keeping the 12 V system healthy.',
            [
              'Cars use a 12 V battery; the alternator recharges it while the engine runs.',
              'With the engine running, charging voltage is typically about 13.8 to 14.4 V.',
              'Disconnect the negative terminal first and reconnect it last.',
              'Batteries can release explosive hydrogen gas: keep sparks and flames away.',
            ],
          ],
          [
            'Starting and lighting circuits',
            'Common electrical faults.',
            [
              'A clicking noise with no cranking often points to a flat battery or poor connections.',
              'Fuses protect circuits: replace a blown fuse with one of the same rating, and find out why it blew.',
              'Check bulbs, earth connections and switches when lights fail.',
              'Corroded terminals are a common cause of starting problems.',
            ],
          ],
          [
            'Diagnosis with a scan tool',
            'Reading fault codes and finding the cause.',
            [
              'Most modern cars have an OBD-II port that a scan tool can read.',
              'A fault code points to a circuit or system, not always to the failed part.',
              'Check wiring, connectors and basic conditions before replacing expensive parts.',
              'Clear codes after the repair and road test the vehicle to confirm the fault is fixed.',
            ],
          ],
        ],
      ],
    ],
    quizzes: [
      [
        'Work safely in a motor vehicle workshop and use tools correctly.',
        [
          'Before working under a lifted vehicle, you must:',
          'Support it on axle stands on firm ground',
          'Rely on the jack alone',
          'Leave the engine running',
          'Remove the wheels first',
        ],
        [
          'Why should engines only be run in ventilated areas?',
          'Exhaust gases contain deadly carbon monoxide',
          'To cool the tyres',
          'To charge the battery faster',
          'It saves fuel',
        ],
        ['A torque wrench is used to tighten fasteners to a specified value.', true],
      ],
      [
        'Explain how petrol and diesel engines work and maintain lubrication.',
        [
          'Which stroke of the four-stroke cycle produces power?',
          'The power stroke, after combustion',
          'The intake stroke',
          'The exhaust stroke',
          'None of them',
        ],
        [
          'How is fuel ignited in a diesel (AGO) engine?',
          'By the heat of compressed air',
          'By spark plugs',
          'By the battery directly',
          'By the exhaust',
        ],
        ['An oil pressure warning light means you should stop the engine immediately.', true],
      ],
      [
        'Service fuel, cooling and braking systems safely.',
        [
          'Why must brake fluid be replaced at intervals?',
          'It absorbs moisture over time',
          'It evaporates completely',
          'It changes colour for fun',
          'It never needs replacing',
        ],
        [
          'A common cause of engine overheating is:',
          'A stuck thermostat or low coolant',
          'New spark plugs',
          'Clean air filter',
          'Correct tyre pressure',
        ],
        ['It is safe to open the radiator cap on a hot engine.', false],
      ],
      [
        'Test the battery, charging and starting systems and diagnose faults.',
        [
          'When disconnecting a car battery, which terminal comes off first?',
          'The negative terminal',
          'The positive terminal',
          'Either, it does not matter',
          'Both at the same time',
        ],
        [
          'Typical charging voltage with the engine running is about:',
          '13.8 to 14.4 V',
          '6 V',
          '230 V',
          '24 to 28 V on every car',
        ],
        ['A fault code from a scan tool always identifies exactly which part has failed.', false],
      ],
    ],
  },
];
