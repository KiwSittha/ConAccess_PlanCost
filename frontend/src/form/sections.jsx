// sections.jsx — หน้าฟอร์ม "กรอก / แก้ไข" ของโปรแกรม PlanCost ทั้ง 12 หมวด
// ทุกช่องผูกกับเซลล์บนชีต "หน้าแรก" ของ PlanCost2020UI-Rev10.xlsm (ดูวิธีเขียนใน fields.jsx)
// เขียนเซลล์/ตัวเลือกเป็นข้อความตรง ๆ (c="E8", l="Setup!F17", v={1}) — test/unit/app-form.test.js อ่านไฟล์นี้ตรวจกับไฟล์ Excel
// การจับคู่กับคอลัมน์ใน Access อยู่ที่ public/plancost.mapping.js ที่เดียว
import { In, Sel, Radio, Check, T, S, Fld, Hint, Suffix, Grid, Col, HRow, Sub, Small, Group, Note, Section, XTable, ModeOnly } from './fields';
import { DATE_HINT, DATE_PH } from '../lib/mapping';

const th = 'flex items-center justify-center border-r border-b border-th-line bg-th px-2.5 py-2 text-center text-xs font-bold text-th-ink';
const tv = 'flex min-w-0 gap-1.5 border-r border-b border-th-line p-1.5';
const tb = 'gt-b flex min-w-0 flex-col items-start gap-1 border-r border-th-line bg-[#F3F6FB] px-3 py-2.5 [&_.pl-1]:pl-0';
const tl = 'text-xs font-bold text-th-ink';

function Sec0() {
  return (
    <Section id="sec-0" num="0" title="SELLER" sub="ข้อมูลผู้ขอ">
      <Grid n={4}>
        <T label="ชื่อผู้ขอ" c="E8" span={2} />
        <T label="ผู้เปิดประมูล / ลูกค้า" c="K8" span={2} />
        <T label="ชื่อผู้ใช้ (Owner)" c="F10" span={2} />
        <T label="โครงการ / Bid No." c="K10" span={2} />
        <Fld label="ต้องการข้อมูลต้นทุน และแจ้งผล ภายในวันที่" span={2}>
          <In c="K11" ph={DATE_PH} />
          <Hint>{DATE_HINT}</Hint>
          <Hint mode="production">สำหรับสอบถามต้นทุน (ไม่กรอกก็ได้)</Hint>
        </Fld>
      </Grid>
    </Section>
  );
}

function Sec1() {
  return (
    <Section id="sec-1" num="1" title="REFERENCE" sub="อ้างอิง">
      <Grid n={2}>
        <Col>
          <Check l="Setup!F17" t="ลูกค้าเคยใช้หม้อแปลงเอกรัฐ S/O" extra={<In c="H13" ph="เลขที่ S/O" w={150} />} />
          <Check l="Setup!F18" t="ลูกค้า (ผู้ใช้) ไม่เคยสั่งหม้อแปลงเอกรัฐ" />
          <Check l="Setup!F19" t="ออกแบบปกติตามมาตรฐานเอกรัฐ" />
        </Col>
        <Col>
          <Check l="Setup!F20" t="อ้างอิงต้นทุนเลขที่" extra={<In c="M13" ph="เลขที่ต้นทุน" w={150} />} />
          <Check l="Setup!F21" t="ออกแบบใหม่เพื่อทดแทนของเดิม" />
          <Check l="Setup!F22" t="ออกแบบตามลูกค้ากำหนด (FIX DIMENSION)" />
        </Col>
      </Grid>
      <Grid n={1}><T label="อื่นๆ" c="E18" /></Grid>
    </Section>
  );
}

function Sec2() {
  return (
    <Section id="sec-2" num="2" title="TECHNICAL DATA" sub="ข้อมูลทางเทคนิค">
      <XTable cols={[
        ['KVA', 0.8, <In c="D21" />], ['Phase', 0.6, <In c="E21" />], ['Hz', 0.8, <Sel l="Setup!HZ" />],
        ['% TAPPING', 1.1, <In c="G21" />], ['Tap', 1.5, <><Sel l="Setup!J24" /><Sel l="Setup!J27" /></>],
        ['PRIMARY VOLTAGE (V.)', 1.2, <In c="K21" />], ['SECONDARY VOLTAGE (V.)', 1.2, <In c="N21" />],
      ]} />
      <XTable cols={[
        ['TYPE OF TRANSFORMER', 1.4, <Sel l="Setup!E34" />], ['หมายเหตุ', 1, <In c="G24" ph="เลือก “-” ต้องระบุ" />],
        ['LOADING TYPE', 1.4, <Sel l="Setup!R34" />], ['หมายเหตุ', 1, <In c="N24" />],
      ]} />
      <Grid n={6}>
        <T label="VECTOR GROUP" c="E25" span={2} />
        <S label="ชนิดตัวนำ" l="Setup!K34" span={2} />
        <T label="หมายเหตุ" c="K25" span={2} />
      </Grid>
    </Section>
  );
}

function Sec3() {
  return (
    <Section id="sec-3" num="3" title="GUARANTEED" sub="ค่ารับประกัน">
      <Group title="มาตรฐาน Loss">
        <Col>
          <Radio l="Setup!F46" v={1} t="มาตรฐานเอกรัฐ (IEC STANDARD ; TOTAL LOSS +10%)" />
          <Radio l="Setup!F46" v={3} t="มาตรฐานเอกรัฐ (TIS STANDARD ; TOTAL LOSS +10%)" />
          <Radio l="Setup!F46" v={2} t="พิเศษ" extra={<Sel l="Setup!N128" w={90} />} />
          <Sub><HRow><Small>อื่นๆ</Small><In c="F30" w={260} /></HRow></Sub>
        </Col>
      </Group>
      <div className="grid overflow-hidden rounded-lg border border-th-line" style={{ gridTemplateColumns: '1.2fr 1.4fr .8fr .9fr .8fr .9fr .9fr' }}>
        <div className={th} style={{ gridColumn: '1', gridRow: '1' }}>CORE LOSS (WATT.)</div>
        <div className={th} style={{ gridColumn: '2', gridRow: '1' }}>COPPER LOSS (WATT.)</div>
        <div className={th} style={{ gridColumn: '3/span 2', gridRow: '1' }}>% Z</div>
        <div className={th} style={{ gridColumn: '5', gridRow: '1' }}>AT (°C)</div>
        <div className={th} style={{ gridColumn: '6/span 2', gridRow: '1' }}>TEMP RISE OIL/WIND. (KELVIN)</div>
        <div className={`gt-v ${tv}`} style={{ gridColumn: '1', gridRow: '2' }}><In c="D33" /></div>
        <div className={`gt-v ${tv}`} style={{ gridColumn: '2', gridRow: '2' }}><In c="F33" /></div>
        <div className={`gt-v ${tv}`} style={{ gridColumn: '3/span 2', gridRow: '2' }}><In c="J33" /></div>
        <div className={`gt-v ${tv}`} style={{ gridColumn: '5', gridRow: '2' }}><In c="M33" /></div>
        <div className={`gt-v ${tv}`} style={{ gridColumn: '6', gridRow: '2' }}><In c="N33" ph="OIL" /></div>
        <div className={`gt-v ${tv}`} style={{ gridColumn: '7', gridRow: '2' }}><In c="O33" ph="WIND." /></div>
        <div className={tb} style={{ gridColumn: '1/span 2', gridRow: '3' }}>
          <span className={tl}>TOLERANCE ของ LOSS</span>
          <Col>
            <Radio l="Setup!E53" v={1} t="ตาม IEC STANDARD" />
            <Radio l="Setup!E53" v={2} t="+ 0%" />
            <Radio l="Setup!E53" v={3} t="อื่นๆ" extra={<In c="F37" w={140} />} />
          </Col>
        </div>
        <div className={tb} style={{ gridColumn: '3/span 2', gridRow: '3' }}>
          <span className={tl}>TOLERANCE ของ % Z</span>
          <Col>
            <Radio l="Setup!I53" v={1} t="ตาม IEC STANDARD" />
            <Radio l="Setup!I53" v={2} t="อื่นๆ" extra={<In c="K37" w={110} />} />
          </Col>
        </div>
        <div className="flex min-w-0 flex-col bg-[#F3F6FB]" style={{ gridColumn: '5/span 3', gridRow: '3' }}>
          <div className={`w-full border-b border-th-line p-2.5 text-center ${tl}`}>IMPULSE : FULL WAVE (kV)</div>
          <div className="grid w-full grid-cols-3 items-center gap-1.5 p-1.5">
            <span className={`text-center ${tl}`}>HV / LV</span><In c="N37" ph="HV" /><In c="O37" ph="LV" />
          </div>
        </div>
      </div>
    </Section>
  );
}

function AccRow({ n, children }) {
  return <div className="grid grid-cols-[28px_minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)] items-center gap-2.5 [&_.in]:h-8"><Small>{n}.</Small>{children}</div>;
}

function Sec4() {
  return (
    <Section id="sec-4" num="4" title="ACCESSORIES" sub="อุปกรณ์ประกอบ">
      <Col>
        <Check l="Setup!F62" t="มาตรฐานเอกรัฐ" />
        <Check l="Setup!F63" t="รายละเอียด เพิ่มเติม" />
      </Col>
      <div className="flex flex-wrap gap-5">
        <div className="flex min-w-0 flex-[3_1_420px] flex-col gap-2">
          <div className="grid grid-cols-[28px_minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)] gap-2.5 text-xs text-muted"><span /><span>อุปกรณ์</span><span>WO/C · W/C</span><span>ยี่ห้อ / หมายเหตุ</span></div>
          <AccRow n={1}><Sel l="Setup!F75" /><Sel l="Setup!I75" /><In c="I45" ph="ยี่ห้อ / หมายเหตุ" /></AccRow>
          <AccRow n={2}><Sel l="Setup!F76" /><Sel l="Setup!I76" /><In c="I47" ph="ยี่ห้อ / หมายเหตุ" /></AccRow>
          <AccRow n={3}><Sel l="Setup!F77" /><Sel l="Setup!I77" /><In c="I49" ph="ยี่ห้อ / หมายเหตุ" /></AccRow>
          <AccRow n={4}><Sel l="Setup!F78" /><Sel l="Setup!I78" /><In c="I51" ph="ยี่ห้อ / หมายเหตุ" /></AccRow>
          <AccRow n={5}><Sel l="Setup!F79" /><Sel l="Setup!I79" /><In c="I53" ph="ยี่ห้อ / หมายเหตุ" /></AccRow>
          <AccRow n={6}><Sel l="Setup!F80" /><Sel l="Setup!I80" /><In c="I55" ph="ยี่ห้อ / หมายเหตุ" /></AccRow>
        </div>
        <div className="flex min-w-0 flex-[2_1_260px] flex-col gap-3">
          <Group title="CABLE BOX TYPE"><HRow><Sel l="Setup!K84" w={90} /><In c="N46" ph="พิเศษ ระบุ" w={160} /></HRow></Group>
          <Group title="ชนิดหางปลา"><HRow><Sel l="Setup!F96" w={110} /><Sel l="Setup!J96" w={130} /></HRow></Group>
          <Group title="ONLOAD TAPCHANGER"><HRow><Sel l="Setup!F103" w={140} /><Sel l="Setup!J103" w={90} /></HRow></Group>
          <T label="อื่นๆ (Comment)" c="M54" />
        </div>
      </div>
      <Grid n={1}><T label="อื่นๆ เพิ่มเติม (อุปกรณ์ประกอบ)" c="E57" /></Grid>
    </Section>
  );
}

function Sec5() {
  return (
    <Section id="sec-5" num="5" title="OTHER" sub="น้ำมัน สี และสภาพแวดล้อม">
      <Grid n={3}>
        <S label="OIL TYPE · น้ำมันหม้อแปลงมาตรฐาน" l="Setup!R110" span={2} />
        <T label="อื่นๆ" c="K62" />
      </Grid>
      <Group title="สี">
        <Col>
          <Radio l="Setup!J109" v={1} t="มาตรฐานเอกรัฐ" extra={<Sel l="Setup!K109" w={240} />} />
          <Radio l="Setup!J109" v={2} t="พิเศษ (ระบุด้านล่าง)" />
        </Col>
        <div className="ml-[26px] flex flex-col gap-3 border-l-2 border-line pl-3.5">
          <Grid n={3}>
            <Group title="ชนิดสี"><Sel l="Setup!J116" /><In c="E68" ph="หรือระบุ" /></Group>
            <Group title="เฉดสี"><Sel l="Setup!L116" /><In c="J68" ph="หรือระบุ" /></Group>
            <Group title="ความหนา (ไมครอน)"><Sel l="Setup!N116" /><In c="N68" ph="หรือระบุ" /></Group>
          </Grid>
          <Grid n={1}><T label="อื่นๆ" c="E70" /></Grid>
        </div>
      </Group>
      <Group title="รายละเอียดสภาพแวดล้อม">
        <Col>
          <Radio l="Setup!E117" v={1} t="มีไอเกลือจากทะเล" />
          <Radio l="Setup!E117" v={2} t="มีฝุ่นมากในการติดตั้งใช้งาน" />
          <Radio l="Setup!E117" v={3} t="มีไอสารเคมี" />
          <Radio l="Setup!E117" v={4} t="มีการเคลื่อนย้ายบ่อยครั้ง" />
          <Radio l="Setup!E117" v={5} t="อื่นๆ" extra={<In c="O72" w={200} />} />
        </Col>
      </Group>
    </Section>
  );
}

function Sec6() {
  return (
    <Section id="sec-6" num="6" title="TEST" sub="การทดสอบ">
      <div className="grid grid-cols-1 gap-x-8 gap-y-4 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <Group title="1. ROUTINE TEST">
            <Col>
              <Radio l="Setup!E124" v={4} t="มอก.384" />
              <Radio l="Setup!E124" v={1} t="IEC STANDARD" />
              <Radio l="Setup!E124" v={2} t="ANSI / IEEE STANDARD" />
              <Radio l="Setup!E124" v={3} t="อื่นๆ" extra={<In c="N75" w={200} />} />
            </Col>
          </Group>
          <Group title="2. TYPE TEST">
            <Col>
              <Check l="Setup!I124" t="IMPULSE : FULL WAVE (HV / LV)" />
              <Sub>
                <HRow><In c="K77" ph="HV" w={90} /><span>/</span><In c="M77" ph="LV" w={90} /><Suffix>kV</Suffix></HRow>
                <Small>(HV SIDE &lt; 20 MVA และ &lt; 22 kV)</Small>
                <Small>(LV SIDE &lt; 630 kVA และ 400 V., 8 MVA และ 6.6 kV., 20 MVA และ 11 kV)</Small>
              </Sub>
              <Check l="Setup!I125" t="CHOPPED WAVE (HV / LV)" />
              <Sub>
                <HRow><In c="K79" ph="HV" w={90} /><span>/</span><In c="M79" ph="LV" w={90} /><Suffix>kV</Suffix></HRow>
                <Small>(HV SIDE และ LV SIDE &lt; 630 kVA และ 400 V., 22 kV ถึง 36 kV ได้ทุกขนาด kVA)</Small>
              </Sub>
              <Check l="Setup!F155" t="TEMP RISE (2 วัน)" />
              <Sub><Small>สามารถทดสอบได้ ขนาด ≤ 5000 kVA</Small></Sub>
            </Col>
          </Group>
          <Group title="3. OIL TEST">
            <Col>
              <Check l="Setup!E129" t="DGA" />
              <Check l="Setup!E130" t="BREAK DOWN VOLTAGE" />
              <Check l="Setup!E131" t="WATER CONTENT" />
              <Check l="Setup!E132" t="POWER FACTOR" />
            </Col>
          </Group>
          <Group title="4. PARTIAL DISCHARGE">
            <Col>
              <Check l="Setup!F137" t="ทดสอบ" extra={<Sel l="Table01!B41" w={110} />} />
              <Sub>
                <Small>ทดสอบ ≤ 2500 kVA {'{OilType HV ≤ 33 kV, LV ≤ 416/240 V.}'}</Small>
                <Small>{'{DryType : Routine เมื่อ HV หรือ LV > 3.6 kV}'}</Small>
              </Sub>
            </Col>
          </Group>
          <Group title="5. POWER FACTOR">
            <Col><Check l="Setup!E134" t="ทดสอบ" /><Sub><Small>(Test หม้อแปลง ความเป็นฉนวน)</Small></Sub></Col>
          </Group>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Group title="6. SOUND LEVEL TEST (1 วัน)">
            <Col><Check l="Setup!F141" t="ทดสอบ" /><Sub><Small>(kVA &lt; 3000 kVA)</Small></Sub></Col>
          </Group>
          <Group title="7. การทดสอบ VIBRATION (1 วัน)"><Col><Check l="Setup!F149" t="ทดสอบ" /></Col></Group>
          <Group title="8. POLARIZATION INDEX TEST"><Col><Check l="Setup!F153" t="ทดสอบ" /></Col></Group>
          <Group title="9. การเข้าดูการทดสอบ">
            <Col>
              <Radio l="Setup!U122" v={1} t="ไม่มี" />
              <Radio l="Setup!U122" v={2} t="มี" />
              <Sub>
                <Small>ถ้ามี</Small>
                <Radio l="Setup!Z122" v={1} t="เข้าโรงงาน" />
                <Radio l="Setup!Z122" v={2} t="Video conference" />
              </Sub>
            </Col>
          </Group>
          <Group title="10. Uncertainty">
            <Col>
              <Radio l="Setup!H157" v={1} t="Yes" />
              <Radio l="Setup!H157" v={2} t="No" />
            </Col>
          </Group>
          <Group title="11. LEAK TEST">
            <Col>
              <Radio l="Setup!S129" v={1} t="EKARAT STANDARD" />
              <Radio l="Setup!S129" v={2} t="CUSTOMER SPECIFY" extra={<><In c="J91" w={90} /><Suffix>kPa</Suffix></>} />
            </Col>
          </Group>
          <Group title="12. ทดสอบ Pressure ถังเปล่า (หม้อแปลง N2)">
            <HRow><In c="O91" w={120} /><Suffix>kPa</Suffix></HRow>
          </Group>
        </div>
      </div>
      <Group title="13. อื่นๆ"><In c="E92" /><In c="E93" /></Group>
    </Section>
  );
}

function Sec7() {
  return (
    <Section id="sec-7" num="7" title="PACKING" sub="บรรจุภัณฑ์">
      <Group title="ลักษณะบรรจุภัณฑ์">
        <Col><Radio l="Setup!F161" v={1} t="มี" /><Radio l="Setup!F161" v={2} t="ไม่มี" /></Col>
      </Group>
      <Group title="1. ชนิด">
        <Col>
          <Radio l="Setup!E164" v={1} t="ลังไม้" />
          <Radio l="Setup!E164" v={2} t="ลังเหล็ก" />
          <Radio l="Setup!E164" v={3} t="พาเลท" />
        </Col>
      </Group>
      <Group title="2. การจัดส่ง">
        <Col><Radio l="Setup!E170" v={1} t="COMPLETE SET" /><Radio l="Setup!E170" v={2} t="แยกชิ้นส่วนประกอบ" /></Col>
        <Grid n={1}>
          <T label="รายละเอียด (บรรทัด 1)" c="E102" />
          <T label="รายละเอียด (บรรทัด 2)" c="E104" />
        </Grid>
      </Group>
    </Section>
  );
}

function Sec8() {
  return (
    <Section id="sec-8" num="8" title="TRANSPORT" sub="การขนส่ง">
      <Group title="1. ปลายทาง">
        <Col align>
          <Radio l="Setup!E180" v={1} t="ในประเทศ" extra={<In c="F108" w={220} />} />
          <Radio l="Setup!E180" v={2} t="ต่างประเทศ" extra={<In c="M108" w={220} />} />
        </Col>
      </Group>
      <Group title="2. ขนส่งทาง">
        <Col align>
          <Radio l="Setup!E186" v={1} t="ทางรถยนต์" extra={<Sel l="Setup!K178" w={150} />} />
          <Radio l="Setup!E186" v={2} t="ทางเรือ" />
        </Col>
      </Group>
      <Group title="3. Transportation test">
        <Col><Check l="Setup!E191" t="ทดสอบ" /><Check l="Setup!G191" t="REPORT" /></Col>
      </Group>
      <Group title="4. SHOCK RECORDER">
        <Col><Radio l="Setup!E194" v={1} t="ONE WAY" /><Radio l="Setup!E194" v={2} t="RETURN" /></Col>
      </Group>
    </Section>
  );
}

function Sec9() {
  return (
    <Section id="sec-9" num="9" title="ETC." sub="ข้อมูลอื่นๆ">
      <Group title="1. วัสดุของลูกค้าส่งให้ประกอบ / ผลิต">
        <Col>
          <Radio l="Setup!E201" v={1} t="ไม่มี" />
          <Radio l="Setup!E201" v={2} t="มี" extra={<In c="K121" w={280} />} />
        </Col>
      </Group>
      <Grid n={3}><T label="2. จำนวนที่ต้องการ" c="F123" suffix="เครื่อง" w={120} /></Grid>
      <Grid n={3}>
        <T label="กำหนดส่งประมาณวันที่" c="L123" ph={DATE_PH} hint={DATE_HINT} />
        <T label="กำหนดการ ประมาณวันที่เปิด S/O" c="L124" ph={DATE_PH} hint={DATE_HINT} />
        <Fld label="หรือภายใน">
          <span className="flex items-center gap-2"><In c="K125" w={80} /><Suffix>วัน</Suffix></span>
          <Hint>นับจากได้รับ S/O รวมวันหยุด</Hint>
          <Hint mode="cost">กรณีสอบถามต้นทุน ไม่ต้องกรอก</Hint>
        </Fld>
      </Grid>
      <Grid n={4}>
        <T label="3. ลูกค้าต้องการ SPARE PARTS" c="H127" span={4} />
        <T label="4. ได้ขอแบบเสนอลูกค้ามาด้วยเลขที่" c="H129" span={3} ph="เลขที่แบบ" />
        <T label="5. มีเอกสารแนบ" c="N129" suffix="แผ่น" />
        <T label="6. ข้อมูลอื่นๆ" c="E131" span={4} />
      </Grid>
    </Section>
  );
}

function Sec10() {
  return (
    <Section id="sec-10" num="10" title="การฝึกอบรม" sub="กรณีผู้ขาย “ต้องการ” ฝ่ายวางแผนจะสำเนาข้อมูลถึงฝ่ายทรัพยากรมนุษย์">
      <Group title="10.1">
        <Col><Radio l="Setup!E234" v={1} t="ไม่ต้องการ" /><Radio l="Setup!E234" v={2} t="ต้องการ" /></Col>
      </Group>
      <Group title="10.2 กรณี “ต้องการ” ให้ระบุ">
        <Grid n={1}>
          <T label="10.2.1 หน่วยงาน / ศูนย์บริการ / อื่นๆ ที่ควรได้รับการอบรม" c="K136" />
          <T label="10.2.2 หัวข้อที่ต้องการอบรม" c="I137" />
        </Grid>
      </Group>
    </Section>
  );
}

const atd = 'border-t border-row px-2.5 py-2 align-top';

function Sec11() {
  return (
    <>
      <ModeOnly mode="production" as="div">
        <Section id="sec-11" num="11" title="APPROVE" sub="สำหรับสอบถามการผลิตหม้อแปลงเท่านั้น">
          <Note warn>กรุณาเลือกหัวข้อ 1 หรือข้อ 2 เท่านั้น</Note>
          <Col>
            <Check l="Setup!E218" t="1. ลูกค้าไม่ต้องการ APPROVE แบบก่อนผลิต" />
            <Check l="Setup!E219" t="2. ลูกค้าต้องการ APPROVE" />
            <Sub>
              <HRow>
                <span>ในวันที่</span><In c="H145" ph={DATE_PH} w={110} />
                <span>และจะแจ้งให้ฝ่ายวิศวกรรมภายใน</span><In c="M145" ph="" w={60} /><span>วัน หลังจากได้รับแบบ</span>
              </HRow>
            </Sub>
          </Col>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[640px] border-collapse text-[13px]">
              <thead>
                <tr className="bg-bg text-left text-muted [&>th]:px-2.5 [&>th]:py-2 [&>th]:font-semibold">
                  <th></th><th>รายการที่วิศวกรรมจะส่งให้ลูกค้า</th><th>รายการที่ลูกค้าเปลี่ยนแปลงได้</th><th>ระยะเวลาที่ผู้ขายจะได้รับแบบ App</th><th>ลูกค้าต้องส่ง Comment กลับ</th>
                </tr>
              </thead>
              <tbody>
                <tr><td className={atd}><Radio l="Setup!E228" v={1} t="2.1" /></td><td className={atd}>ระยะ BOX และ BUSDUCT<br />ส่วนหม้อแปลงผลิตได้</td><td className={atd}>–</td><td className={atd}>–</td><td className={atd}>–</td></tr>
                <tr><td className={atd}><Radio l="Setup!E228" v={2} t="2.2" /></td><td className={atd}>DIMENSION หม้อแปลง ±10%<br />ฐานหม้อแปลง 100%<br />วงจรคอนโทรล</td><td className={atd}>รูปร่างของหม้อแปลง, วงจรคอนโทรล และอุปกรณ์ป้องกัน</td><td className={atd}>Design Input เรียบร้อย</td><td className={atd}>7 – 15 วัน</td></tr>
                <tr><td className={atd}><Radio l="Setup!E228" v={3} t="2.3" /></td><td className={atd}>แบบ 100% ของหม้อแปลง<br /><Small>(จะได้รับแบบหลังจากออกแบบเสร็จ 100%)</Small></td><td className={atd}>–</td><td className={atd}>หลังจากออกแบบเสร็จเรียบร้อยทุกขั้นตอน</td><td className={atd}>3 วัน</td></tr>
              </tbody>
            </table>
          </div>
          <Col>
            <Radio l="Setup!E220" v={1} t="3. ไม่เคยส่งแบบ PRELIMINARY ให้ลูกค้า" />
            <Radio l="Setup!E220" v={2} t="4. เคยส่งแบบ PRELIMINARY เสนอลูกค้า และแนบมาด้วย เลขที่" extra={<In c="K159" w={180} />} />
          </Col>
          <Group title="5. อื่นๆ"><In c="E164" /><In c="E165" /></Group>
        </Section>
      </ModeOnly>
      <ModeOnly mode="cost" as="div">
        <Section id="sec-11-off" num="11" title="APPROVE" sub="สำหรับสอบถามการผลิตหม้อแปลงเท่านั้น" off>
          <Note>ใบสอบถามต้นทุนไม่ต้องป้อนข้อมูลข้อ 11 · เปลี่ยนเป็น “สอบถามการผลิตหม้อแปลง” ด้านบนเพื่อกรอก</Note>
        </Section>
      </ModeOnly>
    </>
  );
}

export const SECTIONS = [
  { id: 'sec-0', nav: '0 · SELLER', C: Sec0 },
  { id: 'sec-1', nav: '1 · REFERENCE', C: Sec1 },
  { id: 'sec-2', nav: '2 · TECHNICAL DATA', C: Sec2 },
  { id: 'sec-3', nav: '3 · GUARANTEED', C: Sec3 },
  { id: 'sec-4', nav: '4 · ACCESSORIES', C: Sec4 },
  { id: 'sec-5', nav: '5 · OTHER', C: Sec5 },
  { id: 'sec-6', nav: '6 · TEST', C: Sec6 },
  { id: 'sec-7', nav: '7 · PACKING', C: Sec7 },
  { id: 'sec-8', nav: '8 · TRANSPORT', C: Sec8 },
  { id: 'sec-9', nav: '9 · ETC.', C: Sec9 },
  { id: 'sec-10', nav: '10 · การฝึกอบรม', C: Sec10 },
  { id: 'sec-11', nav: '11 · APPROVE', C: Sec11 },
];

export function FormSections() {
  return SECTIONS.map(({ id, C }) => <C key={id} />);
}
