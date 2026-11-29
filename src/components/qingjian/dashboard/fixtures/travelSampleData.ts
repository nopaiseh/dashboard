/**
 * FAKE 旅行夹具数据 — 仅测试 / 截图。
 * 禁止真实姓名、航班号、订票号、地址、电话。
 */

export const TRAVEL_FAKE_AS_OF = "2026-11-28";

export const TRAVEL_FAKE_OVERVIEW = {
  block_key: "travel_demo_overview",
  title: "FAKE 周末短途",
  destinations: ["示例市", "示例湾"],
  start_date: "2027-03-12",
  end_date: "2027-03-15",
  companions: ["同行甲", "同行乙"],
  statuses: [
    { label: "去程交通", status: "已订" as const },
    { label: "住宿", status: "待订" as const },
    { label: "返程", status: "待定" as const },
  ],
  note: "示意行程，非真实预订。",
};

export const TRAVEL_FAKE_TRANSPORT = {
  block_key: "travel_demo_transport",
  title: "交通",
  legs: [
    {
      mode: "flight" as const,
      service_number: "XX100",
      depart_at: "2027-03-12T09:15+08:00",
      depart_tz: "Asia/Singapore",
      arrive_at: "2027-03-12T11:05+08:00",
      arrive_tz: "Asia/Kuala_Lumpur",
      from_terminal: "T1",
      to_terminal: "T2",
      ref_tail: "A1",
      booked: true,
      check_in: "应用",
      baggage: "1件23kg",
      status: "已订" as const,
      note: "示意航班",
    },
    {
      mode: "train" as const,
      service_number: "TR9",
      depart_at: "2027-03-15T16:40+08:00",
      depart_tz: "Asia/Kuala_Lumpur",
      arrive_at: "2027-03-15T20:10+08:00",
      arrive_tz: "Asia/Singapore",
      from_terminal: "中央站",
      to_terminal: "终点站",
      status: "待订" as const,
    },
  ],
};

export const TRAVEL_FAKE_STAYS = {
  block_key: "travel_demo_stays",
  title: "住宿",
  stays: [
    {
      name: "示例旅舍",
      address: "示例路 100 号",
      check_in_at: "2027-03-12T15:00+08:00",
      check_in_tz: "Asia/Kuala_Lumpur",
      check_out_at: "2027-03-15T11:00+08:00",
      check_out_tz: "Asia/Kuala_Lumpur",
      ref_tail: "B2",
      booked: false,
      free_cancellation: true,
      free_cancellation_until: "2027-03-10T23:59+08:00",
      status: "待订" as const,
      note: "含早餐示意",
    },
  ],
};

export const TRAVEL_FAKE_ITINERARY = {
  block_key: "travel_demo_itinerary",
  title: "每日行程",
  days: [
    {
      date: "2027-03-12",
      items: [
        {
          kind: "sight" as const,
          title: "示例公园",
          at: "2027-03-12T14:00+08:00",
          tz: "Asia/Kuala_Lumpur",
          transit_note: "地铁示意线",
          note: "步行约 10 分钟",
        },
        {
          kind: "restaurant" as const,
          title: "示例食堂",
          at: "2027-03-12T18:30+08:00",
          tz: "Asia/Kuala_Lumpur",
        },
      ],
    },
    {
      date: "2027-03-13",
      items: [
        {
          kind: "reservation" as const,
          title: "示例展览",
          at: "2027-03-13T10:00+08:00",
          tz: "Asia/Kuala_Lumpur",
          note: "需提前到场",
        },
        {
          kind: "sight" as const,
          title: "示例步道",
          note: "无固定时间",
        },
      ],
    },
  ],
};

export const TRAVEL_FAKE_DOCUMENTS = {
  block_key: "travel_demo_documents",
  title: "证件",
  items: [
    { kind: "passport" as const, label: "护照", status: "已备" as const, expiry_month: "2030-06" },
    { kind: "visa" as const, label: "签证", status: "未备" as const },
    { kind: "insurance" as const, label: "旅行保险", status: "已备" as const },
  ],
};

export const TRAVEL_FAKE_BUDGET = {
  block_key: "travel_demo_budget",
  title: "预算",
  estimate: 1200,
  actual: 350,
  currency: "S$",
  per_person: 600,
  note: "示意金额",
};

export const TRAVEL_FAKE_TODOS = {
  block_key: "travel_demo_todos",
  title: "待办",
  items: [
    {
      title: "确认住宿",
      due: "2027-03-01",
      done: false,
      kind: "book" as const,
    },
    {
      title: "在线值机",
      due: "2027-03-11",
      done: false,
      kind: "check_in" as const,
    },
    {
      title: "收拾行李",
      done: true,
      kind: "pack" as const,
      note: "已列清单",
    },
  ],
};

export const TRAVEL_FAKE_PACKING = {
  block_key: "travel_demo_packing_emergency",
  title: "行李与紧急",
  packing: [
    { label: "充电器", done: true },
    { label: "雨具", done: false },
    { label: "常用药", done: false },
  ],
  emergency: [
    { label: "示意热线", phone: "+65 1234 5678" },
    { label: "住宿前台", phone: "+60 3-1234 5678" },
  ],
};

export const TRAVEL_FAKE_CANDIDATES = {
  block_key: "travel_demo_candidates",
  title: "候选比价",
  flights: [
    {
      label: "早班示意",
      price: 180,
      currency: "S$",
      notes: "含托运行李示意",
      source: "比价甲",
    },
    {
      label: "午班示意",
      price: 210,
      currency: "S$",
      source: "比价乙",
    },
  ],
  hotels: [
    {
      label: "示例旅舍",
      price: 95,
      currency: "S$",
      notes: "含税示意",
      source: "比价丙",
    },
  ],
  note: "仅比价展示，不触发下单。",
};

/** 第二行程（侧栏多 trip 示意）。 */
export const TRAVEL_FAKE_OVERVIEW_B = {
  block_key: "travel_north_overview",
  title: "FAKE 北上",
  destinations: ["示例北城"],
  start_date: "2027-06-01",
  end_date: "2027-06-04",
  companions: ["同行丙"],
  statuses: [{ label: "交通", status: "待定" as const }],
};
