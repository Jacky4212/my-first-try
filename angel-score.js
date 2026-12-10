var angelChords=[{"name": "C", "x": 110, "y": 715}, {"name": "C", "x": 725, "y": 715}, {"name": "Am7", "x": 90, "y": 1088}, {"name": "Am7", "x": 615, "y": 1088}, {"name": "C", "x": 95, "y": 1460}, {"name": "C", "x": 650, "y": 1460}, {"name": "Am7", "x": 110, "y": 1832}, {"name": "Am7", "x": 725, "y": 1832}, {"name": "C", "x": 121, "y": 2363}, {"name": "G", "x": 347, "y": 2363}, {"name": "Am", "x": 416, "y": 2363}, {"name": "Em", "x": 640, "y": 2363}, {"name": "F", "x": 120, "y": 2510}, {"name": "C", "x": 346, "y": 2510}, {"name": "F", "x": 493, "y": 2510}, {"name": "G", "x": 720, "y": 2510}, {"name": "C", "x": 76, "y": 2809}, {"name": "G", "x": 302, "y": 2809}, {"name": "Am", "x": 372, "y": 2809}, {"name": "Em", "x": 598, "y": 2809}, {"name": "F", "x": 120, "y": 2956}, {"name": "C", "x": 346, "y": 2956}, {"name": "F", "x": 494, "y": 2956}, {"name": "G", "x": 720, "y": 2956}, {"name": "C", "x": 211, "y": 3254}, {"name": "G", "x": 392, "y": 3254}, {"name": "Am", "x": 583, "y": 3254}, {"name": "F", "x": 164, "y": 3401}, {"name": "G", "x": 347, "y": 3401}, {"name": "C", "x": 526, "y": 3401}, {"name": "F", "x": 210, "y": 3548}, {"name": "G", "x": 392, "y": 3548}, {"name": "C", "x": 571, "y": 3548}, {"name": "Am", "x": 762, "y": 3548}, {"name": "F", "x": 74, "y": 3695}, {"name": "G", "x": 302, "y": 3695}, {"name": "C", "x": 212, "y": 3993}, {"name": "G", "x": 392, "y": 3993}, {"name": "Am", "x": 584, "y": 3993}, {"name": "F", "x": 165, "y": 4140}, {"name": "G", "x": 347, "y": 4140}, {"name": "C", "x": 526, "y": 4140}, {"name": "F", "x": 210, "y": 4287}, {"name": "G", "x": 392, "y": 4287}, {"name": "Em", "x": 583, "y": 4287}, {"name": "Am", "x": 762, "y": 4287}, {"name": "F", "x": 74, "y": 4434}, {"name": "G", "x": 392, "y": 4434}, {"name": "C", "x": 674, "y": 4434}, {"name": "C", "x": 76, "y": 4732}, {"name": "G", "x": 302, "y": 4732}, {"name": "Am", "x": 371, "y": 4732}, {"name": "Em", "x": 595, "y": 4732}, {"name": "F", "x": 119, "y": 4879}, {"name": "C", "x": 346, "y": 4879}, {"name": "F", "x": 494, "y": 4879}, {"name": "G", "x": 720, "y": 4879}, {"name": "C", "x": 212, "y": 5177}, {"name": "G", "x": 392, "y": 5177}, {"name": "Am", "x": 584, "y": 5177}, {"name": "F", "x": 165, "y": 5324}, {"name": "G", "x": 347, "y": 5324}, {"name": "C", "x": 526, "y": 5324}, {"name": "F", "x": 210, "y": 5471}, {"name": "G", "x": 392, "y": 5471}, {"name": "C", "x": 571, "y": 5471}, {"name": "Am", "x": 762, "y": 5471}, {"name": "F", "x": 74, "y": 5618}, {"name": "G", "x": 302, "y": 5618}, {"name": "C", "x": 212, "y": 5916}, {"name": "G", "x": 392, "y": 5916}, {"name": "Am", "x": 583, "y": 5916}, {"name": "F", "x": 164, "y": 6063}, {"name": "G", "x": 347, "y": 6063}, {"name": "C", "x": 526, "y": 6063}, {"name": "F", "x": 210, "y": 6210}, {"name": "G", "x": 392, "y": 6210}, {"name": "Em", "x": 582, "y": 6210}, {"name": "Am", "x": 763, "y": 6210}, {"name": "F", "x": 74, "y": 6357}, {"name": "G", "x": 392, "y": 6357}, {"name": "C", "x": 674, "y": 6357}, {"name": "G", "x": 122, "y": 6504}, {"name": "C", "x": 302, "y": 6504}];

// The introductory tablature uses standard tuning and fret numbers relative to the capo.
// Tokens give string/fret pairs at each attack. Underscores join simultaneous notes.
function angelIntro(bar,capo){
  var pickup='53_21 30 21 13 13 11 10 21';
  var lines=[pickup,'53_21 21 30 21 21',pickup.replace('53','50'),
    '50_21 21 30 21 21 13 11 10 23',pickup,'53_21 21 30 21 21 30 21 23',
    '50_10 30 21 13 13 30 10_21 30','50_10_21 30 21 13'];
  var beats=[[0,.5,1,1.5,2,2.5,3,3.5],[0,.5,1,1.5,2],[0,.5,1,1.5,2,2.5,3,3.5],
    [0,.5,1,1.5,2,3,3.25,3.5,3.75],[0,.5,1,1.5,2,2.5,3,3.5],[0,.5,1,1.5,2,2.5,3.5,3.75],
    [0,.5,1,1.5,2,2.5,3,3.5],[0,.5,1,1.5]];
  return lines[bar].split(' ').flatMap(function(attack,i){
    var beat=beats[bar][i], end=bar===1?3:bar===7?2:4;
    return attack.split('_').map(function(pair){
      var string=Number(pair[0]),fret=Number(pair[1]);
      return {string:string,fret:fret,pitch:[64,59,55,50,45,40][string-1]+fret+capo,
        beat:beat,duration:Math.min(1.25,end-beat),velocity:string>=4?91:83};
    });
  });
}
var angelIntroColumns=[
  [49,100,152,203,254,305,357,408],[511,562,614,665,717],
  [41,84,127,171,213,257,300,344],[430,473,517,560,603,646,690,733,776],
  [43,89,134,180,225,271,317,363],[454,500,545,591,637,683,729,774],
  [49,100,152,203,254,305,357,408],[511,562,614,665]
];
var angelTargets=angelIntroColumns.map(function(columns,bar){
  var notes=angelIntro(bar,0), beats=Array.from(new Set(notes.map(function(n){return n.beat;})));
  return notes.map(function(n){
    var scale=1080/813;
    return {x:columns[beats.indexOf(n.beat)]*scale,y:(647+280*Math.floor(bar/2)+(n.string-1)*22.5)*scale,beat:bar*4+n.beat};
  });
});
