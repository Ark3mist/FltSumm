/**
 * FltSumm — Flight Crew Announcements Module (announcements.js)
 * Extracted from MAB FO Crew Announcement Manual (MH/FO/CAM Rev 03.3.0, Chapter 2 & Ad-Hoc)
 * plus standard Flight Deck Go-Around / Missed Approach & Personal Custom slots.
 */
(function (global) {
  'use strict';

  const PA_TOKENS = [
    { token: '{FLIGHT_NO}', label: 'Flight No' },
    { token: '{DESTINATION}', label: 'Destination' },
    { token: '{DESTINATION_AIRPORT}', label: 'Dest Airport' },
    { token: '{DEPARTURE}', label: 'Departure' },
    { token: '{FLIGHT_TIME}', label: 'Flight Time (EN)' },
    { token: '{FLIGHT_TIME_BM}', label: 'Flight Time (BM)' },
    { token: '{PIC_NAME}', label: 'PIC' },
    { token: '{FO_NAME}', label: 'FO' },
    { token: '{ICC_NAME}', label: 'ICC' },
    { token: '{CREW_COUNT}', label: 'Crew Count' },
    { token: '{ETA}', label: 'ETA' },
    { token: '{GREETING}', label: 'Greeting (EN)' },
    { token: '{GREETING_BM}', label: 'Greeting (BM)' }
  ];

  const ANNOUNCEMENT_GROUPS = [
    {
      group: 'Pre-Flight & Welcome (CAM 2.1)',
      items: [
        {
          id: 'welcome_1',
          shortLabel: 'Welcome',
          title: '2.1.1 Welcome Announcement — Option 1',
          en: [
            'A very good {GREETING} ladies and gentlemen, this is Captain {PIC_NAME}.',
            'On behalf of Malaysia Airlines, First Officer {FO_NAME}, In-Charge Cabin Crew {ICC_NAME}, and the rest of the crew, I would like to welcome you onboard {FLIGHT_NO} to {DESTINATION}.',
            'Our flight time to {DESTINATION} is {FLIGHT_TIME}. The weather en-route is expected to be generally fine, and the weather forecast in {DESTINATION} is pleasant. I will get back to you with the latest arrival information prior to our descent into {DESTINATION}.',
            "We will be departing shortly, and our flight's progress can be monitored on the Flight Info channel of our inflight entertainment system.",
            'Malaysian regulations require all passengers to strictly obey crew instructions, posted placards, and lighted signs. Please fasten your seatbelt whenever you are seated just in case we encounter unexpected turbulence.',
            "It's a pleasure having all of you on board today, so please sit back, relax, and enjoy our warm Malaysian Hospitality. Thank you."
          ].join('\n\n'),
          bm: [
            'Selamat {GREETING_BM} tuan-tuan dan puan-puan yang dihormati, saya Kapten {PIC_NAME} adalah juruterbang penerbangan anda.',
            'Bagi pihak Malaysia Airlines dan anak-anak kapal, saya ingin mengucapkan selamat datang ke penerbangan {FLIGHT_NO} ke {DESTINATION}.',
            'Penerbangan kita ke {DESTINATION} akan mengambil masa selama {FLIGHT_TIME_BM}. Cuaca sepanjang penerbangan kita diramalkan baik dan cuaca di {DESTINATION} diramalkan baik. Saya akan kembali dengan maklumat ketibaan terkini sebelum membuat penurunan ke {DESTINATION}.',
            "Kita akan berlepas sebentar lagi dan maklumat penerbangan terkini dapat dilihat melalui rangkaian 'Flight Info' dari sistem hiburan penerbangan anda.",
            'Undang-undang Malaysia mewajibkan semua penumpang mematuhi arahan anak-anak kapal, tanda pelekat arahan, dan tanda isyarat yang dinyalakan. Pastikan tali pinggang keselamatan sentiasa dipasang sewaktu berada di tempat duduk, terutama ketika pesawat menghadapi cuaca yang kurang baik dan tidak dijangka.',
            'Kami berasa gembira dapat bersama-sama dengan anda pada hari ini dan berharap anda akan menikmati layanan Malaysian Hospitality kami. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'welcome_2',
          shortLabel: null,
          title: '2.1.2 Welcome Announcement — Option 2 (Crew Intro)',
          en: [
            "A very good {GREETING} ladies and gentlemen, this is your Captain {PIC_NAME}. On behalf of Malaysia Airlines, I'd like to welcome you onboard {FLIGHT_NO} to {DESTINATION}.",
            'With me in the flight deck today is First Officer {FO_NAME}. In the cabin, we have {CREW_COUNT} cabin crew led by {ICC_NAME}. They are here to ensure that your safety and comfort are well looked after during the flight.',
            'Our flight time to {DESTINATION} is {FLIGHT_TIME}. The weather conditions for the flight are forecast to be smooth, and the weather in {DESTINATION} is expected to be fine.',
            "As we may encounter some unexpected turbulence along the way, please have your seatbelts securely fastened throughout the flight. If you would like to follow the progress of the flight, you may do so via the 'Flight Info' channel in the inflight entertainment system.",
            "We will be departing shortly, and in the meantime, I'd like to invite you to sit back, relax, and enjoy the flight. Thank you for choosing Malaysia Airlines."
          ].join('\n\n'),
          bm: [
            'Selamat {GREETING_BM} tuan-tuan dan puan-puan. Saya Kapten {PIC_NAME}, adalah juruterbang anda. Bagi pihak Malaysia Airlines dan semua anak-anak kapal, saya ingin mengucapkan selamat datang ke penerbangan {FLIGHT_NO} ke {DESTINATION}.',
            'Bersama-sama saya di dek penerbangan pada hari ini adalah Pegawai Pertama {FO_NAME}, dan di dalam kabin kami mempunyai {CREW_COUNT} anak-anak kapal yang diketuai oleh {ICC_NAME}. Mereka akan memastikan keselamatan dan keselesaan anda dijaga dengan baik semasa penerbangan.',
            'Penerbangan ini akan mengambil masa selama {FLIGHT_TIME_BM}. Keadaan cuaca untuk penerbangan ini diramalkan baik dan cuaca di {DESTINATION} dijangka baik.',
            "Sila pastikan tali pinggang keselamatan anda sentiasa dipasang sepanjang penerbangan ini, terutama ketika keadaan cuaca yang kurang baik dan tidak dijangka. Sekiranya anda ingin mengikuti perkembangan penerbangan, anda boleh berbuat demikian melalui rangkaian 'Flight Info' dari sistem hiburan penerbangan anda.",
            'Kita akan berlepas sebentar lagi. Sementara itu, nikmatilah layanan Malaysian Hospitality kami dan terima kasih kerana memilih Malaysia Airlines.'
          ].join('\n\n')
        },
        {
          id: 'delayed_dep',
          shortLabel: 'Delayed Dep',
          title: '2.1.3 Delayed Departure',
          en: [
            'Ladies and gentlemen, this is your Captain.',
            'Our departure to {DESTINATION} will be delayed {DEP_DELAY} while we wait for air traffic control clearance / ground loading / technical checks to be completed.',
            'As we expect to depart shortly, please remain in your seat and secure your seatbelt. We sincerely apologise for the delay and inconvenience. Thank you.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, ini adalah Kapten anda.',
            'Pelepasan kita ke {DESTINATION} akan mengalami sedikit kelewatan {DEP_DELAY_BM} sementara kami menunggu kebenaran untuk berlepas daripada kawalan trafik udara / proses muatan darat selesai.',
            'Oleh kerana kita akan berlepas sebentar lagi, sila berada di tempat duduk dan pasangkan tali keledar anda. Kami memohon maaf di atas kelewatan dan segala kesulitan. Terima kasih.'
          ].join('\n\n')
        }
      ]
    },
    {
      group: 'In-Flight & Pre-Descent (CAM 2.2 – 2.3)',
      items: [
        {
          id: 'enroute',
          shortLabel: null,
          title: '2.2 En-Route Announcement',
          en: [
            'Ladies and gentlemen, this is Captain {PIC_NAME}.',
            "We are currently cruising smoothly en-route to {DESTINATION}. The weather en-route is fine, and the weather in {DESTINATION} is expected to be pleasant. More flight information can be found on the 'Flight Info' channel in the inflight entertainment system.",
            "We expect to arrive in {DESTINATION} at {ETA}. I'll get back to you with the latest arrival information prior to our descent. In the meantime, I'll leave you in the good hands of our award-winning cabin crew. Sit back, relax, and enjoy your flight. Thank you."
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, saya adalah juruterbang anda, Kapten {PIC_NAME}.',
            "Kita sedang terbang menuju ke {DESTINATION}. Cuaca sepanjang penerbangan adalah baik, dan cuaca di {DESTINATION} dijangka baik. Maklumat mengenai penerbangan ini boleh diperolehi daripada rangkaian 'Flight Info' di dalam sistem hiburan penerbangan ini.",
            'Kita dijangka tiba di {DESTINATION} pada jam {ETA}. Saya akan kembali semula bersama maklumat lanjut sebelum penerbangan turun nanti. Sekian buat masa ini, sementara itu nikmatilah perkhidmatan di dalam penerbangan ini. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'predescent_1',
          shortLabel: 'Pre-Descent',
          title: '2.3.1 Pre-Descent Announcement — Option 1',
          en: [
            'Ladies and gentlemen, this is Captain {PIC_NAME} with an arrival update.',
            'We will soon begin our descent into {DESTINATION}. The weather in {DESTINATION} is reported to be fine with a pleasant temperature, and we expect to land at {ETA}.',
            "On behalf of Malaysia Airlines, I hope you've enjoyed your flight with us, and I wish you a pleasant stay in {DESTINATION} or anywhere else in the world we take you.",
            'Cabin Crew, prepare the cabin for arrival.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, saya Kapten {PIC_NAME} bersama laporan maklumat ketibaan.',
            'Cuaca di {DESTINATION} dilaporkan baik dan kita dijangka mendarat pada jam {ETA}.',
            'Bagi pihak Malaysia Airlines, saya berharap anda berasa gembira bersama kami di dalam penerbangan ini dan semoga kita berjumpa lagi pada penerbangan yang akan datang. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'predescent_2',
          shortLabel: null,
          title: '2.3.2 Pre-Descent Announcement — Option 2',
          en: [
            'Good {GREETING} ladies and gentlemen, this is Captain {PIC_NAME}. I trust you have rested well and enjoyed your flight with us so far.',
            'We will be descending shortly for {DESTINATION_AIRPORT}. The weather in {DESTINATION} is reported to be fine, and our expected arrival time is {ETA}.',
            'On behalf of the rest of the crew, thank you for choosing to fly with Malaysia Airlines. We wish you a pleasant stay ahead in {DESTINATION} and a safe journey if you have an onward connection.',
            'Cabin Crew, prepare the cabin for arrival.'
          ].join('\n\n'),
          bm: [
            'Selamat {GREETING_BM} tuan-tuan dan puan-puan, ini adalah juruterbang anda sekali lagi.',
            'Kita akan terbang turun sebentar lagi menuju ke {DESTINATION_AIRPORT}. Cuaca di {DESTINATION} dilaporkan baik dan kita dijangka akan mendarat pada jam {ETA}.',
            'Bagi pihak anak-anak kapal yang lain, saya ingin mengucapkan terima kasih kerana memilih untuk terbang bersama Malaysia Airlines. Kepada anda yang mengakhiri penerbangan di sini, selamat beristirahat, dan kepada yang akan meneruskan perjalanan, selamat menuju ke destinasi yang seterusnya. Terima kasih.'
          ].join('\n\n')
        }
      ]
    },
    {
      group: 'Ad-Hoc & Irregular Ops (CAM 2.4 & Flight Deck)',
      items: [
        {
          id: 'go_around',
          shortLabel: 'Go-Around',
          title: 'Go-Around / Missed Approach',
          en: [
            'Ladies and gentlemen, this is your Captain speaking.',
            'As you may have noticed, we have discontinued our approach into {DESTINATION} and climbed back to a safe altitude. This is a standard precautionary go-around procedure due to runway spacing / weather conditions on final approach, and at no time was the safety of the aircraft compromised.',
            'Air Traffic Control is now positioning us for another approach into {DESTINATION}, and we expect to land in approximately 15 minutes. Please remain seated with your seatbelt securely fastened. Thank you for your patience and understanding.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, ini adalah Kapten anda.',
            'Seperti yang anda sedia maklum, kami telah membatalkan cubaan mendarat sebentar tadi ke {DESTINATION} dan sedang mendaki semula ke paras selamat. Ini adalah prosedur keselamatan standard disebabkan oleh faktor jarak trafik di landasan / keadaan cuaca, dan keselamatan pesawat sentiasa terjamin.',
            'Pihak Kawalan Trafik Udara sedang mengatur semula laluan kita untuk pendaratan seterusnya di {DESTINATION}, dan kita dijangka mendarat dalam masa kira-kira 15 minit lagi. Sila kekal duduk dan pastikan tali pinggang keselamatan anda sentiasa dipasang. Terima kasih atas kesabaran dan kerjasama anda.'
          ].join('\n\n')
        },
        {
          id: 'awaiting_bay',
          shortLabel: 'Waiting for Bay',
          title: '2.4.1 Waiting for Bay Number / Awaiting Parking Bay',
          en: [
            'Ladies and gentlemen, this is your Captain. Welcome to {DESTINATION}.',
            'Our assigned parking bay is currently occupied / we are awaiting our bay number from ground control. Please remain seated with your seatbelt fastened until we are fully docked.',
            'We expect to dock in a few minutes / I will get back to you once we have more information from the airport authorities. Thank you for flying with us, and we appreciate your patience and understanding. Thank you.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, selamat datang ke {DESTINATION}.',
            'Tempat parkir pesawat yang telah ditetapkan untuk kita masih belum dikosongkan / kami sedang menunggu nombor parkir pesawat daripada pihak kawalan darat. Sila berada di tempat duduk anda sehingga isyarat pasangkan tali pinggang keledar dipadamkan.',
            'Kita dijangka tiba di terminal dalam masa beberapa minit lagi / Saya akan kembali semula dengan maklumat selanjutnya sejurus mendapat maklumat terkini daripada pihak kawalan trafik udara. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'holding',
          shortLabel: 'Holding',
          title: '2.4.2 Holding / Delayed Approach',
          en: [
            'Ladies and gentlemen, this is your Captain. Due to air traffic control / weather conditions at {DESTINATION}, we are required to hold while we wait for our turn to land.',
            "We now expect to land at {ETA} / I'll get back to you once we have an update from Air Traffic Control. Thank you."
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, disebabkan oleh arahan kawalan trafik udara / keadaan cuaca di {DESTINATION}, kita dikehendaki menunggu giliran untuk mendarat.',
            'Kita dijangka mendarat pada jam {ETA} / Saya akan kembali semula bersama maklumat selanjutnya sejurus mendapat maklumat terkini daripada pihak kawalan trafik udara. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'turbulence',
          shortLabel: 'Turbulence',
          title: 'Unexpected Turbulence — Fasten Seatbelt',
          en: [
            'Ladies and gentlemen, this is your Captain. We are currently experiencing some turbulence.',
            'For your safety, please return to your seat immediately and ensure your seatbelt is securely fastened. Cabin Crew, please take your seats. Thank you.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, ini adalah Kapten anda. Pesawat sedang mengalami keadaan cuaca yang kurang baik.',
            'Demi keselamatan anda, sila kembali ke tempat duduk dengan segera dan pastikan tali pinggang keledar dipasang dengan kemas. Anak-anak kapal sila duduk. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'aircraft_change',
          shortLabel: null,
          title: '2.4.3 Changing Airplane / Cancelling Flight',
          en: [
            'Ladies and gentlemen, this is your Captain. Due to technical reasons / operational requirements / unfavourable weather, there is a change in aircraft / this flight has been cancelled.',
            'Please disembark and take all your belongings with you. Our ground staff will be on hand to assist. We apologise for the inconvenience. Thank you.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, ini adalah Kapten anda. Disebabkan oleh masalah teknikal / keperluan operasi / keadaan cuaca yang kurang baik, pesawat terpaksa ditukar / penerbangan ini telah dibatalkan.',
            'Anda dikehendaki turun dari pesawat ini bersama-sama dengan bagasi anda. Kakitangan darat kami bersedia untuk membantu anda. Kami memohon maaf di atas segala kesulitan. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'inspection',
          shortLabel: null,
          title: '2.4.4 Inspection by Authorities',
          en: [
            'Ladies and gentlemen, this is your Captain. We have been informed that the local authorities will be boarding the aircraft for inspection.',
            'Please remain in your seat and keep the aisles clear. Ensure you have your travel documents and boarding pass ready for inspection. We appreciate your compliance and understanding. Thank you.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, ini adalah juruterbang anda. Kami telah dimaklumkan bahawa pihak berkuasa tempatan akan menaiki pesawat untuk membuat pemeriksaan.',
            'Sila berada di tempat duduk anda dan pastikan laluan tidak terhalang. Pastikan dokumen perjalanan dan pas masuk anda sedia untuk diperiksa. Kami menghargai kerjasama daripada anda. Terima kasih.'
          ].join('\n\n')
        },
        {
          id: 'diversion',
          shortLabel: null,
          title: '3.6.3 After Landing — Diversion',
          en: [
            'Ladies and gentlemen, this is your Captain. Due to weather / operational restrictions at {DESTINATION}, we have diverted and landed safely.',
            'Please remain seated with your seatbelt fastened until the seatbelt sign is switched off. All electronic devices must remain switched off until doors are opened. We will keep you updated with the latest information. Thank you for your patience.'
          ].join('\n\n'),
          bm: [
            'Tuan-tuan dan puan-puan, disebabkan keadaan cuaca / kekangan operasi di {DESTINATION}, kita telah dilencongkan dan selamat mendarat.',
            'Sila berada di tempat duduk sehingga tanda isyarat pasangkan tali keledar dipadamkan. Semua peralatan elektronik hendaklah dipadamkan sehingga pintu pesawat dibuka. Kami akan kembali semula bersama maklumat terkini. Terima kasih atas kesabaran anda.'
          ].join('\n\n')
        }
      ]
    },
    {
      group: 'Custom Pilot Script',
      items: [
        {
          id: 'custom_personal',
          shortLabel: 'My Custom PA',
          title: 'Personal / Custom Flight Crew PA',
          en: [
            'Good {GREETING} ladies and gentlemen, this is Captain {PIC_NAME} from the flight deck.',
            'Welcome aboard {FLIGHT_NO} bound for {DESTINATION}. Our flight time today is {FLIGHT_TIME}. Please keep your seatbelt fastened whenever seated, and enjoy your flight with us. Thank you.'
          ].join('\n\n'),
          bm: [
            'Selamat {GREETING_BM} tuan-tuan dan puan-puan, saya Kapten {PIC_NAME} dari dek penerbangan.',
            'Selamat datang ke penerbangan {FLIGHT_NO} menuju ke {DESTINATION}. Masa penerbangan kita hari ini ialah {FLIGHT_TIME_BM}. Sila pastikan tali pinggang keselamatan sentiasa dipasang semasa duduk. Terima kasih.'
          ].join('\n\n')
        }
      ]
    }
  ];

  const ANNOUNCEMENTS_BY_ID = {};
  ANNOUNCEMENT_GROUPS.forEach((grp) => {
    grp.items.forEach((item) => {
      ANNOUNCEMENTS_BY_ID[item.id] = item;
    });
  });

  function getAnnouncementById(id) {
    return ANNOUNCEMENTS_BY_ID[id] || ANNOUNCEMENTS_BY_ID.welcome_1;
  }

  global.FlightAnnouncements = {
    PA_TOKENS,
    ANNOUNCEMENT_GROUPS,
    ANNOUNCEMENTS_BY_ID,
    getAnnouncementById
  };
})(window);
