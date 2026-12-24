/** Slips that are put right as you type: only ones with a single sensible answer. */
import type { Book } from "./words";

const pairs = `teh the|hte the|adn and|nad and|taht that|thta that|waht what|whihc which|wich which|whcih which|thsi this|htis this|tihs this|wiht with|wtih with|ahve have|hvae have|hsa has
dont don't|doesnt doesn't|didnt didn't|isnt isn't|wasnt wasn't|werent weren't|hasnt hasn't|havent haven't|couldnt couldn't|wouldnt wouldn't|shouldnt shouldn't|arent aren't
recieve receive|recieved received|recieves receives|recieving receiving|beleive believe|beleived believed|acheive achieve|acheived achieved|acheivement achievement|percieve perceive|percieved perceived|concieve conceive|seperate separate|seperated separated|seperately separately|seperation separation
definately definitely|definatly definitely|occured occurred|occuring occurring|occurence occurrence|occurences occurrences|occurance occurrence|refered referred|refering referring|prefered preferred|transfered transferred|begining beginning|comming coming|untill until|allways always|alot a lot|accross across
arguement argument|arguements arguments|goverment government|enviroment environment|enviromental environmental|developement development|managment management|measurment measurement|measurments measurements|agreemnt agreement|experiement experiment|experiements experiments|experimant experiment
neccessary necessary|necesary necessary|neccesary necessary|necessarilly necessarily|accomodate accommodate|accomodates accommodates|embarass embarrass|harrass harass|millenium millennium|posession possession|succesful successful|successfull successful|succesfully successfully|sucessful successful|sucess success|succes success
independant independent|independantly independently|existance existence|persistant persistent|consistant consistent|consistantly consistently|resistence resistance|relevent relevant|relevence relevance|apparant apparent|apparantly apparently|correspondance correspondence|occassion occasion|occassionally occasionally|occasionaly occasionally
wether whether|wheter whether|whehter whether|thier their|becuase because|becasue because|beacuse because|becouse because|betwen between|bewteen between|beween between|throught through|thorugh through|thier their|therfore therefore|howver however|hwoever however|altough although|allthough although|eventhough even though
similiar similar|similarily similarly|simular similar|diffrent different|differnt different|diferent different|diffrence difference|differnce difference|signficant significant|significent significant|signifcant significant|significanly significantly|signficantly significantly|particulary particularly|particularily particularly|generaly generally|usualy usually|actualy actually|finaly finally|basicly basically|specificaly specifically|especialy especially
reasearch research|reserach research|resaerch research|litterature literature|litrature literature|hypothesys hypothesis|hypotesis hypothesis|analysys analysis|anaylsis analysis|anlaysis analysis|analsis analysis|statisical statistical|statistcal statistical|paramter parameter|paramters parameters|parmeter parameter|paramater parameter|paramaters parameters|algoritm algorithm|algorithim algorithm|algorthm algorithm
funtion function|funtions functions|fucntion function|equasion equation|propery property|propeties properties|proccess process|procces process|proccesses processes|assesment assessment|asessment assessment|refrence reference|refrences references|explaination explanation|pronounciation pronunciation|implementaion implementation|implemention implementation|informaton information|infomation information|knowlege knowledge|knowlegde knowledge
exmaple example|examle example|exampel example|exapmle example|follwing following|folowing following|follwed followed|consequentely consequently|subsequentially subsequently|approximatly approximately|aproximately approximately|aproach approach|apporach approach|appraoch approach|appropiate appropriate|approriate appropriate|availible available|avaliable available|availabe available|possiblity possibility|probabilty probability|responsability responsibility|reponsible responsible|reponse response
demonstate demonstrate|demostrate demonstrate|desribe describe|describtion description|discription description|investigage investigate|indentify identify|identifed identified|consitent consistent|constist consist|contruct construct|structre structure|strucure structure|charachteristic characteristic|charateristics characteristics|charecteristics characteristics|tendancy tendency|threshhold threshold|noticable noticeable|publically publicly|suprise surprise|suprising surprising|suprisingly surprisingly|truely truly|wierd weird|writting writing|writen written|widley widely|yeild yield|yeilds yields`;
export const SLIPS = new Map(pairs.split(/[|\n]/).map((p) => { const i = p.indexOf(" "); return [p.slice(0, i), p.slice(i + 1)] as const; }).filter(([a, b]) => a !== b));

/** The one word a slip must be, or null if there is any doubt. Capitals inside, and names, are left alone. */
export function certain(word: string, book: Book): string | null {
  const low = word.toLowerCase(), listed = SLIPS.get(low);
  if (listed) return word === low ? listed : word === low[0].toUpperCase() + low.slice(1) ? listed[0].toUpperCase() + listed.slice(1) : null;
  if (word !== low || word.length < 5 || !/^[a-z]+$/.test(word)) return null;
  const swapped = new Set<string>(), doubled = new Set<string>(), ok = (w: string) => w !== word && book.correct(w);
  for (let i = 0; i < word.length; i++) {
    if (i + 1 < word.length) { const w = word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2); if (ok(w)) swapped.add(w); }
    const more = word.slice(0, i) + word[i] + word.slice(i); if (ok(more)) doubled.add(more);
    if (word[i] === word[i + 1]) { const less = word.slice(0, i) + word.slice(i + 1); if (ok(less)) doubled.add(less); }
  }
  const all = [...new Set([...swapped, ...doubled])];
  return all.length === 1 ? all[0] : null;
}
